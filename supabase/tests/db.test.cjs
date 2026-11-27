// Database test suite. Run: npm run test:db
// Runs supabase/setup.sql against PGlite with Supabase's auth schema stubbed, then exercises
// every server function and the row-level security rules as real signed-in users would.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('fs');
const path = require('path');

const SETUP = process.argv[2] || path.join(__dirname, '..', 'setup.sql');
let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failures++;
};

(async () => {
  const db = new PGlite();
  // --- Minimal Supabase environment ---
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    grant usage on schema public to anon, authenticated;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, banned_until timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant execute on function auth.uid() to anon, authenticated;
    -- Supabase grants everything on new public tables/functions by default; the schema must lock this down itself.
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
  `);

  const sql = fs.readFileSync(SETUP, 'utf8');
  await db.exec(sql);
  ok(true, 'setup.sql runs on a fresh database');
  await db.exec(sql);
  ok(true, 'setup.sql runs a second time without errors (re-runnable)');

  const ids = { alice: '11111111-1111-1111-1111-111111111111', bob: '22222222-2222-2222-2222-222222222222', pat: '33333333-3333-3333-3333-333333333333', eve: '44444444-4444-4444-4444-444444444444' };
  const signup = (id, email, meta) => db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [id, email, meta]);
  await signup(ids.alice, 'alice@test.dev', { name: 'Alice Park', phone: '(347) 555-0101', role: 'customer' });
  await signup(ids.pat, 'pat@test.dev', { name: 'Pat Owner', phone: '(718) 555-0102', role: 'partner' });
  await signup(ids.eve, 'eve@test.dev', { name: 'Eve Snoop', phone: '(718) 555-0103' });

  const as = async (uid, fn) => {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${uid ? 'authenticated' : 'anon'};`);
    try {
      return await fn();
    } finally {
      await db.exec('reset role');
    }
  };
  const one = async (q, p) => (await db.query(q, p)).rows[0];
  const err = async (f) => {
    try {
      await f();
      return null;
    } catch (e) {
      return e.message;
    }
  };

  // --- Profiles created by trigger ---
  const aliceProfile = await one(`select * from public.profiles where id = $1`, [ids.alice]);
  ok(aliceProfile && aliceProfile.role === 'customer' && /^ALICE-[0-9A-F]{4}$/.test(aliceProfile.referral_code), `profile auto-created with referral code ${aliceProfile?.referral_code}`);
  ok((await one(`select role from public.profiles where id=$1`, [ids.pat])).role === 'partner', 'partner role from sign-up metadata');

  await signup(ids.bob, 'bob@test.dev', { name: 'Bob Lee', phone: '(347) 555-0104', referral_code: aliceProfile.referral_code.toLowerCase() });
  const bobProfile = await one(`select * from public.profiles where id=$1`, [ids.bob]);
  ok(bobProfile.referred_by === aliceProfile.referral_code && bobProfile.credit_cents === 1000, 'invite code gives the new customer $10 credit');
  ok(await as(null, async () => (await one(`select public.referral_code_exists($1) v`, [aliceProfile.referral_code])).v === true), 'anon can check an invite code before signing up');

  // --- Public catalogue ---
  const counts = await as(null, async () => one(`select (select count(*) from public.laundries)::int l, (select count(*) from public.services)::int s, (select count(*) from public.reviews)::int r`));
  ok(counts.l === 8 && counts.s === 138 && counts.r === 39, `anon can browse catalogue (${counts.l} laundries, ${counts.s} services, ${counts.r} reviews)`);
  ok((await as(null, () => err(() => db.query(`select * from public.profiles`)))) !== null, 'anon cannot read profiles');

  // --- Customer data ---
  await as(ids.alice, async () => {
    await db.query(`insert into public.addresses (id, label, line1, city, state, zip) values ('a_alice', 'Home', '10 Test St', 'Brooklyn', 'NY', '11215')`);
    await db.query(`insert into public.payment_methods (id, brand, last4, exp, holder) values ('p_alice', 'visa', '4242', '12/30', 'Alice Park')`);
    await db.query(`update public.profiles set default_address_id='a_alice', default_payment_id='p_alice', favorites = array['l_evergreen'] where id = auth.uid()`);
  });
  ok((await as(ids.alice, () => err(() => db.query(`insert into public.payment_methods (brand, last4, exp) values ('visa', '4242424242424242', '12/30')`)))) !== null, 'a full card number cannot be stored');
  ok((await as(ids.alice, () => err(() => db.query(`update public.profiles set credit_cents = 99999 where id = auth.uid()`)))) !== null, 'customer cannot give themselves credit');
  ok((await as(ids.alice, () => err(() => db.query(`update public.profiles set role = 'partner' where id = auth.uid()`)))) !== null, 'customer cannot change their own role');
  ok((await as(ids.eve, async () => (await db.query(`select * from public.addresses`)).rows.length)) === 0, "another user cannot see Alice's addresses");
  ok((await as(ids.alice, () => err(() => db.query(`update public.laundries set rating = 1 where id = 'l_evergreen'`)))) !== null, 'customer cannot edit a laundry');

  // --- Place order at a demo laundry ---
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const later = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const orderPayload = (laundryId, lines, extra = {}) => ({
    laundryId, lines, speed: 'standard', pickup: { date: tomorrow, window: '09:00-11:00' }, delivery: { date: later, window: '17:00-19:00' },
    addressId: 'a_alice', paymentId: 'p_alice', carePrefs: { detergent: 'eco', waterTemp: 'cold', dryHeat: 'low', softener: false, finish: 'fold', starch: 'none', notes: 'hi' },
    tipCents: 300, useCredit: true, ...extra,
  });
  const o1 = await as(ids.alice, async () => (await one(`select public.place_order($1) o`, [orderPayload('l_evergreen', [{ itemId: 'l_evergreen_wf', qty: 24 }], { promoCode: 'fresh20' })])).o);
  // Price tampering: the app sends only item + qty; a fake price in the payload must be ignored.
  ok(o1.lines[0].priceCents === 210 && o1.pricing.subtotalCents === 5040, `server prices from the database (24 lb x $2.10 = ${o1.pricing.subtotalCents})`);
  ok(o1.pricing.discountCents === 1008 && o1.pricing.serviceFeeCents === 252 && o1.pricing.deliveryFeeCents === 0, `FRESH20 promo, 5% service fee, free delivery over threshold (total ${o1.pricing.totalCents})`);
  ok(o1.simulated === true && o1.estimated === true && o1.status === 'placed', 'demo laundry order is simulated and estimated');
  ok((await as(ids.alice, () => err(() => db.query(`select public.place_order($1)`, [orderPayload('l_evergreen', [{ itemId: 'l_evergreen_wf', qty: 24 }], { promoCode: 'FRESH20' })]))) || '').includes('already used'), 'a promo code cannot be reused');
  ok((await as(ids.alice, () => err(() => db.query(`select public.place_order($1)`, [orderPayload('l_evergreen', [{ itemId: 'l_evergreen_wf', qty: 2 }])]))) || '').includes('minimum'), 'minimum order is enforced');
  ok((await as(ids.alice, () => err(() => db.query(`select public.place_order($1)`, [{ ...orderPayload('l_evergreen', [{ itemId: 'l_evergreen_wf', qty: 24 }]), addressId: 'a_someone_else' }]))) || '').includes('address'), "can't order to someone else's address");
  ok((await as(ids.alice, () => err(() => db.query(`insert into public.orders (number, lines, pickup, delivery, address, care_prefs, pricing, driver) values ('X','[]','{}','{}','{}','{}','{}','{}')`)))) !== null, 'orders cannot be inserted directly, only through place_order');
  ok((await as(ids.eve, async () => (await db.query(`select * from public.orders`)).rows.length)) === 0, "another customer cannot see Alice's orders");

  // --- Demo engine advances the order ---
  for (let i = 0; i < 8; i++) {
    await db.query(`update public.orders set timeline = jsonb_set(timeline, array[(jsonb_array_length(timeline)-1)::text, 'at'], to_jsonb(public.now_ms() - 60000)) where id = $1`, [o1.id]);
    await as(ids.alice, () => db.query(`select public.advance_demo_orders()`));
  }
  const o1done = await one(`select * from public.orders where id=$1`, [o1.id]);
  ok(o1done.status === 'delivered' && o1done.timeline.length === 8, `demo order advanced through all 8 stages (${o1done.status})`);
  ok(o1done.estimated === false && Number(o1done.actual_weight_lb) > 0, `demo laundry weighed the load at ${o1done.actual_weight_lb} lb and re-priced to ${o1done.pricing.totalCents}`);
  const n = await as(ids.alice, async () => (await db.query(`select title from public.notifications order by created_at`)).rows.map((r) => r.title));
  ok(n.includes('Order placed') && n.includes('Delivered') && n.includes('Weighed and in the wash'), `customer got status notifications (${n.length})`);

  // --- Rating ---
  const rated = await as(ids.alice, async () => (await one(`select public.rate_order($1, 5, 'Great', array['On time'], 200) o`, [o1.id])).o);
  ok(rated.rated && rated.pricing.tipCents === 500, 'rating saves a review and adds the extra tip');
  const ev = await one(`select review_count, rating from public.laundries where id='l_evergreen'`);
  ok(ev.review_count === 762, `laundry rating updated (${ev.rating}, ${ev.review_count} reviews)`);
  ok((await as(ids.alice, () => err(() => db.query(`select public.rate_order($1, 5, 'again', array[]::text[], 0)`, [o1.id])))) !== null, 'an order can only be rated once');

  // --- Partner registers a laundry ---
  const lid = await as(ids.pat, async () => (await one(`select public.register_laundry($1) id`, [{
    name: 'Pat Wash', tagline: 'Test', about: 'About', neighborhood: 'Gowanus', address: '1 Pat St', city: 'Brooklyn', state: 'NY', zip: '11217', phone: '(718) 555-0109',
    turnaroundHrs: 24, expressAvailable: true, expressFeeCents: 900, expressHrs: 8, minOrderCents: 2000, deliveryFeeCents: 399, freeDeliveryOverCents: 4500,
    tags: ['New'], eco: false, hours: [{ day: 1, open: '07:00', close: '21:00' }], cover: { colors: ['#000000', '#ffffff'], pattern: 'waves', icon: 'water' },
    services: [{ category: 'wash_fold', name: 'Wash & Fold', priceCents: 200, unit: 'lb', popular: true }, { category: 'dry_clean', name: 'Shirt', priceCents: 400, unit: 'item' }],
  }])).id);
  ok(!!lid && (await one(`select laundry_id from public.profiles where id=$1`, [ids.pat])).laundry_id === lid, 'partner registered a laundry with services');
  ok((await as(ids.pat, () => err(() => db.query(`select public.register_laundry('{"name":"Second"}')`)))) !== null, 'one laundry per partner account');
  await as(ids.pat, () => db.query(`update public.laundries set tagline = 'Updated' where id = $1`, [lid]));
  ok((await one(`select tagline from public.laundries where id=$1`, [lid])).tagline === 'Updated', 'owner can edit their laundry');
  ok((await as(ids.pat, () => err(() => db.query(`update public.laundries set rating = 5 where id = $1`, [lid])))) !== null, 'owner cannot fake their rating');
  const patSvc = (await one(`select id from public.services where laundry_id=$1 and unit='lb'`, [lid])).id;
  await as(ids.pat, () => db.query(`update public.services set price_cents = 210 where id = $1`, [patSvc]));
  ok((await one(`select price_cents from public.services where id=$1`, [patSvc])).price_cents === 210, 'owner can change their prices');
  ok((await as(ids.pat, async () => (await db.query(`update public.services set price_cents = 1 where laundry_id = 'l_evergreen' returning id`)).rows.length)) === 0, "owner cannot change another laundry's prices");

  // --- Order from a real (owned) laundry: partner drives it ---
  const o2 = await as(ids.alice, async () => (await one(`select public.place_order($1) o`, [orderPayload(lid, [{ itemId: patSvc, qty: 20 }, { itemId: 'l_evergreen_wf', qty: 5 }])])).o);
  ok(o2.simulated === false && o2.lines.length === 1, "real laundry order is not simulated and ignores another laundry's items");
  ok((await as(ids.pat, async () => (await db.query(`select id from public.orders`)).rows.map((r) => r.id))).join() === o2.id, "partner sees only their laundry's orders");
  ok((await as(ids.alice, () => err(() => db.query(`select public.set_order_status($1, 'confirmed')`, [o2.id])))) !== null, 'customer cannot move an order forward');
  ok((await as(ids.pat, () => err(() => db.query(`select public.set_order_status($1, 'delivered')`, [o2.id])))) !== null, 'partner cannot skip stages');
  for (const s of ['confirmed', 'driver_to_pickup', 'picked_up']) await as(ids.pat, () => db.query(`select public.set_order_status($1, $2)`, [o2.id, s]));
  ok(((await as(ids.pat, () => err(() => db.query(`select public.set_order_status($1, 'processing')`, [o2.id])))) || '').includes('Weigh'), 'partner must weigh before cleaning');
  const weighed = await as(ids.pat, async () => (await one(`select public.set_order_weight($1, 18.5) o`, [o2.id])).o);
  ok(weighed.pricing.subtotalCents === Math.round(18.5 * 210) && Number(weighed.actual_weight_lb) === 18.5, `weigh-in re-prices the order (${weighed.pricing.subtotalCents})`);
  for (const s of ['processing', 'ready', 'out_for_delivery', 'delivered']) await as(ids.pat, () => db.query(`select public.set_order_status($1, $2)`, [o2.id, s]));
  ok((await one(`select status from public.orders where id=$1`, [o2.id])).status === 'delivered', 'partner delivered the order');
  ok((await one(`select orders_completed from public.laundries where id=$1`, [lid])).orders_completed === 1, 'completed order counted for the laundry');
  ok((await as(ids.pat, async () => (await db.query(`select * from public.notifications where kind='partner'`)).rows.length)) >= 1, 'partner notified of new order');

  await as(ids.alice, () => db.query(`select public.rate_order($1, 4, 'Nice', array[]::text[], 0)`, [o2.id]));
  const rv = await one(`select id from public.reviews where order_id=$1`, [o2.id]);
  await as(ids.pat, () => db.query(`select public.reply_to_review($1, 'Thanks!')`, [rv.id]));
  ok((await one(`select reply from public.reviews where id=$1`, [rv.id])).reply.text === 'Thanks!', 'owner replied to a review');
  ok((await as(ids.eve, () => err(() => db.query(`select public.reply_to_review($1, 'hack')`, [rv.id])))) !== null, "others cannot reply as the laundry");
  await as(ids.eve, () => db.query(`select public.report_review($1)`, [rv.id]));
  ok((await one(`select hidden_review_ids from public.profiles where id=$1`, [ids.eve])).hidden_review_ids.includes(rv.id), 'reported review is hidden for the reporter');

  // --- Cancel, decline, issue ---
  const o3 = await as(ids.alice, async () => (await one(`select public.place_order($1) o`, [orderPayload(lid, [{ itemId: patSvc, qty: 15 }])])).o);
  await as(ids.alice, () => db.query(`select public.cancel_order($1, 'Changed my mind')`, [o3.id]));
  ok((await one(`select status from public.orders where id=$1`, [o3.id])).status === 'cancelled', 'customer cancelled before pickup');
  const o4 = await as(ids.alice, async () => (await one(`select public.place_order($1) o`, [orderPayload(lid, [{ itemId: patSvc, qty: 15 }])])).o);
  await as(ids.pat, () => db.query(`select public.set_order_status($1, 'declined')`, [o4.id]));
  ok((await one(`select status from public.orders where id=$1`, [o4.id])).status === 'declined', 'partner declined a new order');
  await as(ids.alice, () => db.query(`select public.report_issue($1, 'Item missing', 'One sock did not come back.')`, [o2.id]));
  ok((await one(`select issue from public.orders where id=$1`, [o2.id])).issue.kind === 'Item missing', 'customer reported an issue');

  // --- Referral reward on first delivered order ---
  await as(ids.bob, async () => {
    await db.query(`insert into public.addresses (id, line1, city, state, zip) values ('a_bob', '20 Bob St', 'Brooklyn', 'NY', '11215')`);
    await db.query(`insert into public.payment_methods (id, brand, last4, exp) values ('p_bob', 'amex', '1005', '03/29')`);
  });
  const aliceCreditBefore = (await one(`select credit_cents from public.profiles where id=$1`, [ids.alice])).credit_cents;
  const o5 = await as(ids.bob, async () => (await one(`select public.place_order($1) o`, [{ ...orderPayload('l_brightside', [{ itemId: 'l_brightside_wf', qty: 20 }]), addressId: 'a_bob', paymentId: 'p_bob' }])).o);
  ok(o5.pricing.creditCents === 1000, 'invite credit applied at checkout');
  for (let i = 0; i < 8; i++) {
    await db.query(`update public.orders set timeline = jsonb_set(timeline, array[(jsonb_array_length(timeline)-1)::text, 'at'], to_jsonb(public.now_ms() - 60000)) where id = $1`, [o5.id]);
    await as(ids.bob, () => db.query(`select public.advance_demo_orders()`));
  }
  ok((await one(`select credit_cents from public.profiles where id=$1`, [ids.alice])).credit_cents === aliceCreditBefore + 1000, 'inviter earned $10 when the friend\'s first order was delivered');

  // --- Account deletion ---
  const o6 = await as(ids.alice, async () => (await one(`select public.place_order($1) o`, [orderPayload(lid, [{ itemId: patSvc, qty: 15 }])])).o);
  ok(((await as(ids.alice, () => err(() => db.query(`select public.delete_my_account()`)))) || '').includes('in progress'), 'customer with an active order is asked to finish it first');
  await as(ids.pat, () => db.query(`select public.delete_my_account()`));
  ok(!(await one(`select 1 x from auth.users where id=$1`, [ids.pat])), 'partner account deleted');
  ok((await one(`select status, laundry_id from public.orders where id=$1`, [o6.id])).status === 'declined', "deleted laundry's open orders were declined");
  ok(!(await one(`select 1 x from public.laundries where id=$1`, [lid])), 'laundry and its services removed');
  await as(ids.bob, () => db.query(`select public.delete_my_account()`));
  const bobOrder = await one(`select customer_id, customer_name, address from public.orders where id=$1`, [o5.id]);
  ok(bobOrder.customer_id === null && bobOrder.customer_name === 'Deleted user' && bobOrder.address.line1 === 'Removed', 'deleted customer orders are anonymised');
  ok(!(await one(`select 1 x from public.profiles where id=$1`, [ids.bob])) && !(await one(`select 1 x from public.addresses where id='a_bob'`)), 'profile, addresses and cards removed');

  // --- Privilege lock-down despite Supabase default grants ---
  ok((await as(ids.eve, () => err(() => db.query(`select public.move_order(o, 'delivered') from public.orders o limit 1`)))) !== null, 'internal functions cannot be called by users');
  ok((await as(null, () => err(() => db.query(`select public.place_order('{}')`)))) !== null, 'signed-out visitors cannot place orders');

  // --- Super admin ---
  const admin = '55555555-5555-5555-5555-555555555555';
  const faker = '66666666-6666-6666-6666-666666666666';
  await signup(admin, 'Admin@Crisply.com', { name: 'Crisply Admin' });
  await signup(faker, 'faker@test.dev', { name: 'Fake Admin', role: 'admin' });
  ok((await one(`select role from public.profiles where id=$1`, [admin])).role === 'admin', 'account listed in app_admins becomes admin at sign-up');
  ok((await one(`select role from public.profiles where id=$1`, [faker])).role === 'customer', 'sending role "admin" at sign-up does not make anyone an admin');
  ok(((await as(ids.alice, () => err(() => db.query(`select public.admin_stats()`)))) || '').includes('Only Crisply admins'), 'customers cannot open admin stats');
  const stats = await as(admin, async () => (await one(`select public.admin_stats() s`)).s);
  ok(stats.ordersTotal >= 5 && stats.daily.length === 14 && stats.gmvCents > 0 && stats.revenueCents > 0, `admin stats: ${stats.ordersTotal} orders, GMV ${stats.gmvCents}, revenue ${stats.revenueCents}`);
  const allOrders = (await one(`select count(*)::int n from public.orders`)).n;
  ok((await as(admin, async () => (await db.query(`select id from public.orders`)).rows.length)) === allOrders, 'admin can read every order');
  const users = await as(admin, async () => (await one(`select public.admin_users() u`)).u);
  ok(users.some((u) => u.email === 'alice@test.dev' && u.orders > 0), `admin user list includes order activity (${users.length} accounts)`);

  const aliceCredit = (await one(`select credit_cents from public.profiles where id=$1`, [ids.alice])).credit_cents;
  await as(admin, () => db.query(`select public.admin_grant_credit($1, 500, 'Sorry for the delay')`, [ids.alice]));
  ok((await one(`select credit_cents from public.profiles where id=$1`, [ids.alice])).credit_cents === aliceCredit + 500, 'admin granted $5 credit');
  ok((await as(ids.alice, () => err(() => db.query(`select public.admin_grant_credit($1, 50000, 'free')`, [ids.alice])))) !== null, 'customers cannot grant themselves credit');

  ok(((await as(admin, () => err(() => db.query(`select public.admin_set_user($1, true)`, [admin])))) || '').includes('own account'), 'admin cannot suspend themselves');
  await as(admin, () => db.query(`select public.admin_set_user($1, true)`, [ids.eve]));
  ok((await one(`select banned_until from auth.users where id=$1`, [ids.eve])).banned_until !== null, 'suspended user is banned from logging in');
  await as(admin, () => db.query(`select public.admin_set_user($1, false)`, [ids.eve]));
  ok((await one(`select banned_until from auth.users where id=$1`, [ids.eve])).banned_until === null, 'restored user can log in again');

  await as(admin, () => db.query(`select public.admin_set_laundry('l_evergreen', '{"suspended": true}')`));
  ok((await as(null, async () => (await db.query(`select id from public.laundries where id='l_evergreen'`)).rows.length)) === 0, 'suspended laundry is hidden from customers');
  ok(((await as(ids.alice, () => err(() => db.query(`select public.place_order($1)`, [orderPayload('l_evergreen', [{ itemId: 'l_evergreen_wf', qty: 24 }])])))) || '') !== '', 'no orders to a suspended laundry');
  await as(admin, () => db.query(`select public.admin_set_laundry('l_evergreen', '{"suspended": false, "featured": true}')`));
  ok((await as(null, async () => (await db.query(`select featured from public.laundries where id='l_evergreen'`)).rows[0]?.featured)) === true, 'restored and featured laundry is visible again');

  const o7 = await as(ids.alice, async () => (await one(`select public.place_order($1) o`, [orderPayload('l_brightside', [{ itemId: 'l_brightside_wf', qty: 20 }])])).o);
  await as(admin, () => db.query(`select public.admin_cancel_order($1, 'Duplicate order')`, [o7.id]));
  ok((await one(`select status from public.orders where id=$1`, [o7.id])).status === 'cancelled', 'admin cancelled an order');

  const withIssue = await one(`select id from public.orders where issue is not null limit 1`);
  await as(admin, () => db.query(`select public.admin_resolve_issue($1, 'Found the sock, sorry!', 300)`, [withIssue.id]));
  ok((await one(`select issue from public.orders where id=$1`, [withIssue.id])).issue.resolved === true, 'admin resolved an issue report with credit');

  await as(ids.eve, () => db.query("select public.report_review('r_l_brightside_0')"));
  const openReports = (await as(admin, async () => (await one("select public.admin_stats() s")).s)).openReports;
  ok(openReports >= 1, 'admin sees open review reports (' + openReports + ')');
  const reported = await one(`select r.id, r.laundry_id, l.review_count from public.reviews r join public.laundries l on l.id = r.laundry_id where r.id in (select review_id from public.review_reports) limit 1`);
  if (reported) {
    await as(admin, () => db.query(`select public.admin_moderate_review($1, true)`, [reported.id]));
    ok(!(await one(`select 1 x from public.reviews where id=$1`, [reported.id])) && (await one(`select review_count from public.laundries where id=$1`, [reported.laundry_id])).review_count === reported.review_count - 1, 'admin removed a reported review and updated the rating');
  } else ok(false, 'expected a reported review to moderate');

  await as(admin, () => db.query(`select public.admin_save_promo('{"code":"welcome10","label":"$10 off","kind":"flat","value":1000}')`));
  ok((await one(`select kind from public.promos where code='WELCOME10'`)).kind === 'flat', 'admin created a promo code');
  ok(((await as(admin, () => err(() => db.query(`select public.admin_save_promo('{"code":"x","kind":"flat","value":1000}')`)))) || '').includes('3 to 20'), 'invalid promo codes are rejected');
  ok((await as(null, async () => (await db.query(`select id from public.laundries`)).rows.length)) > 0, 'signed-out visitors can still browse laundries');

  console.log(failures ? `\n${failures} FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error('ERROR', e.message, e.where ?? '', e.position ?? '');
  process.exit(1);
});
