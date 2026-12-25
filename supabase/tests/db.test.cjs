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
    -- Supabase Vault stand-in (the real one encrypts the secret column).
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant select,insert on storage.objects to authenticated;
    create schema vault;
    create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, secret text, description text, created_at timestamptz default now());
    create function vault.create_secret(new_secret text, new_name text default null, new_description text default '') returns uuid
      language sql as $$ insert into vault.secrets (name, secret, description) values (new_name, new_secret, new_description) returning id $$;
    create function vault.update_secret(secret_id uuid, new_secret text default null, new_name text default null, new_description text default null) returns void
      language sql as $$ update vault.secrets set secret = coalesce(new_secret, secret), name = coalesce(new_name, name), description = coalesce(new_description, description) where id = secret_id $$;
    create view vault.decrypted_secrets as select id, name, secret as decrypted_secret, description, created_at from vault.secrets;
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
  const { step, advance } = require('./pilot.cjs')(db, as);
  await advance(ids.pat,o2,'confirmed');
  ok(o2.driver.name === 'Unassigned' && await err(() => step(ids.alice,o2,'assign_pickup')), 'real orders start unassigned and customers cannot dispatch');
  ok(await err(() => as(ids.pat, () => db.query("select public.set_order_status($1,'driver_to_pickup')",[o2.id]))), 'legacy status calls cannot bypass dispatch');
  await advance(ids.pat,o2,'driver_to_pickup');
  ok(await err(() => step(ids.pat,o2,'collect',{code:'WRONG',bags:2})), 'wrong bag code blocked');
  await step(ids.pat,o2,'collect',{code:o2.number,bags:2});
  ok(await err(() => step(ids.pat,o2,'receive',{code:o2.number,bags:1})), 'mismatched count blocked');
  ok(await err(() => as(ids.pat, () => db.query("select public.set_order_weight($1,12)",[o2.id]))), 'cannot weigh before receipt');
  await step(ids.pat,o2,'receive',{code:o2.number,bags:2});
  ok(((await as(ids.pat, () => err(() => db.query(`select public.set_order_status($1, 'processing')`, [o2.id])))) || '').includes('Weigh'), 'partner must weigh before cleaning');
  const weighed = await as(ids.pat, async () => (await one(`select public.set_order_weight($1, 18.5) o`, [o2.id])).o);
  ok(weighed.pricing.subtotalCents === Math.round(18.5 * 210) && Number(weighed.actual_weight_lb) === 18.5, `weigh-in re-prices the order (${weighed.pricing.subtotalCents})`);
  for (const s of ['processing', 'ready', 'out_for_delivery', 'delivered']) await advance(ids.pat,o2,s);
  ok(await err(() => step(ids.pat,o2,'complete')), 'only customer can confirm receipt');
  ok(await err(() => as(ids.alice, () => db.query("select public.rate_order($1,5,'Great',array[]::text[],0)",[o2.id]))), 'cannot rate before receipt');
  await step(ids.alice,o2,'complete');
  const done = await one('select pilot,driver from public.orders where id=$1',[o2.id]);
  ok(done.pilot.completedAt && done.pilot.events.length===7 && done.driver.name==='Jamie Smith','two drivers, four verified handoffs and receipt recorded');
  ok(await err(() => step(ids.alice,o2,'complete')), 'receipt cannot be duplicated');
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
  const costs = (uid) => as(uid, () => db.query('insert into public.route_costs(order_id,pickup_cents,return_cents) values ($1,400,500)',[o2.id]));
  ok(done.pilot.partnerCents===Math.round(weighed.pricing.subtotalCents*0.85), 'partner share recorded at completion');
  ok(await err(() => costs(ids.alice)), 'customers cannot record driver pay');
  await costs(admin);
  ok(!(await as(ids.alice, () => one('select * from public.route_costs'))), 'driver pay is private');
  ok((await as(admin, () => one('select pickup_cents + return_cents as cost from public.route_costs'))).cost===900,'admin sees both route costs');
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

  // --- Payments: settings, Stripe holds, cash, expiry ---
  const asService = async (fn) => {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role service_role;`);
    try {
      return await fn();
    } finally {
      await db.exec('reset role');
    }
  };
  const cfg0 = await as(null, async () => (await one(`select public.payment_config() c`)).c);
  ok(cfg0.stripe === false && cfg0.cash === true && cfg0.demo === true, 'payment options default to test cards and cash until Stripe is connected');
  ok(!JSON.stringify(cfg0).includes('sk_'), 'public payment config contains no secrets');
  ok(((await as(ids.alice, () => err(() => db.query(`select public.stripe_server_config()`)))) || '').includes('permission denied'), 'customers cannot read the Stripe server config');
  ok(((await as(ids.alice, () => err(() => db.query(`select public.stripe_record_payment('{}')`)))) || '').includes('permission denied'), 'customers cannot record payments themselves');
  ok(((await as(admin, () => err(() => db.query(`select public.admin_save_payment_settings('{"stripeEnabled": true}')`)))) || '').includes('Connect your Stripe'), 'online payments cannot be switched on before Stripe is connected');
  ok(((await as(ids.alice, () => err(() => db.query(`select public.admin_save_payment_settings('{"cashEnabled": false}')`)))) || '').includes('Only Crisply admins'), 'customers cannot change payment settings');

  const fakeKey = 'sk_test_' + 'x'.repeat(24) + 'AbCd';
  await asService(() => db.query(`select public.stripe_save_connection($1)`, [{ secretKey: fakeKey, webhookSecret: 'whsec_test123', accountId: 'acct_1', accountName: 'Crisply Test', accountCountry: 'US', chargesEnabled: true, pmcId: 'pmc_1', webhookEndpointId: 'we_1', webhookUrl: 'https://x.supabase.co/functions/v1/stripe/webhook', siteUrl: 'https://crisply.example.com' }]));
  const server = await asService(async () => (await one(`select public.stripe_server_config() c`)).c);
  ok(server.secretKey === fakeKey && server.webhookSecret === 'whsec_test123', 'Stripe secrets are stored in Vault and readable by the payment function');
  const adminPay = await as(admin, async () => (await one(`select public.admin_payment_settings() s`)).s);
  ok(adminPay.connected && adminPay.stripeEnabled && !adminPay.demoEnabled && adminPay.mode === 'test' && adminPay.webhookReady, 'first Stripe connection turns online payments on and test cards off');
  ok(!JSON.stringify(adminPay).includes(fakeKey) && adminPay.secretKeyHint.endsWith('AbCd'), 'admins see only a hint of the secret key');
  const cfg1 = await as(ids.alice, async () => (await one(`select public.payment_config() c`)).c);
  ok(cfg1.stripe === true && cfg1.demo === false, 'checkout now offers online payment');
  ok(((await as(ids.alice, () => err(() => db.query(`select public.place_order($1)`, [orderPayload('l_brightside', [{ itemId: 'l_brightside_wf', qty: 20 }])])))) || '').includes('Test cards are turned off'), 'test cards are refused once switched off');

  // A new partner laundry to check what laundries can see.
  const quinn = '77777777-7777-7777-7777-777777777777';
  await signup(quinn, 'quinn@test.dev', { name: 'Quinn Partner', role: 'partner' });
  const qlid = await as(quinn, async () => (await one(`select public.register_laundry($1) id`, [{
    name: 'Quinn Clean', city: 'Brooklyn', state: 'NY', zip: '11211', turnaroundHrs: 24, minOrderCents: 1000, deliveryFeeCents: 399, freeDeliveryOverCents: 4500,
    hours: [{ day: 1, open: '07:00', close: '21:00' }], services: [{ category: 'wash_fold', name: 'Wash & Fold', priceCents: 200, unit: 'lb' }, { category: 'dry_clean', name: 'Shirt', priceCents: 500, unit: 'item' }],
  }])).id);
  const qLb = (await one(`select id from public.services where laundry_id=$1 and unit='lb'`, [qlid])).id;
  const qItem = (await one(`select id from public.services where laundry_id=$1 and unit='item'`, [qlid])).id;

  const s1 = await as(ids.alice, async () => (await one(`select public.place_order($1) o`, [{ ...orderPayload(qlid, [{ itemId: qLb, qty: 15 }], { useCredit: false, tipCents: 0 }), paymentId: null, paymentMode: 'stripe' }])).o);
  ok(s1.status === 'awaiting_payment' && s1.payment_mode === 'stripe' && s1.payment_status === 'pending' && !!s1.payment_expires_at, `online order waits for payment (${s1.number}, ${s1.pricing.totalCents} cents)`);
  ok((await as(quinn, async () => (await db.query(`select id from public.orders where id=$1`, [s1.id])).rows.length)) === 0, 'the laundry cannot see an order before it is paid for');
  ok(!(await as(quinn, async () => (await db.query(`select 1 from public.notifications where order_id=$1`, [s1.id])).rows.length)), 'the laundry is not notified before payment');
  ok(((await asService(() => err(() => db.query(`select public.stripe_order_context($1, $2)`, [s1.id, quinn])))) || '').includes('not found'), 'the laundry cannot open payment details of an unpaid order');
  ok(((await asService(() => err(() => db.query(`select public.stripe_order_context($1, $2)`, [s1.id, ids.eve])))) || '').includes('not found'), 'other customers cannot open payment details');
  const ctx = await asService(async () => (await one(`select public.stripe_order_context($1, $2) c`, [s1.id, ids.alice])).c);
  ok(ctx.role === 'customer' && ctx.customer.email === 'alice@test.dev' && ctx.payments.length === 0, 'payment function sees the order and customer email');

  const total1 = s1.pricing.totalCents;
  await asService(() => db.query(`select public.stripe_record_payment($1)`, [{ orderId: s1.id, kind: 'checkout', status: 'open', amountCents: total1, checkoutSessionId: 'cs_1', checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_1', checkoutExpiresAt: new Date(Date.now() + 3600e3).toISOString() }]));
  ok((await one(`select status from public.orders where id=$1`, [s1.id])).status === 'awaiting_payment', 'an open checkout does not release the order');
  const funded = await asService(async () => (await one(`select public.stripe_record_payment($1) r`, [{ orderId: s1.id, checkoutSessionId: 'cs_1', paymentIntentId: 'pi_1', status: 'requires_capture', capturableCents: total1, methodType: 'card', methodLabel: 'Visa •••• 4242', paymentMethodId: 'pm_1' }])).r);
  ok(funded.order.status === 'placed' && funded.order.payment_status === 'authorized' && funded.order.amount_held_cents === total1 && funded.order.payment_label === 'Visa •••• 4242', 'a payment hold sends the order to the laundry');
  ok((await as(quinn, async () => (await db.query(`select title from public.notifications where order_id=$1`, [s1.id])).rows[0]?.title)) === 'New order request', 'the laundry is notified once the hold is in place');
  ok((await as(ids.alice, async () => (await db.query(`select id from public.payments where order_id=$1`, [s1.id])).rows.length)) === 1, 'customers can see their own payments');
  ok((await as(ids.eve, async () => (await db.query(`select id from public.payments where order_id=$1`, [s1.id])).rows.length)) === 0, "customers cannot see other people's payments");

  for (const st of ['confirmed', 'driver_to_pickup', 'picked_up']) await advance(quinn,s1,st,admin);
  const quote = await as(quinn, async () => (await one(`select public.set_order_weight($1, 18) o`, [s1.id])).o);
  const after = await one(`select payment_status, amount_held_cents from public.orders where id=$1`, [s1.id]);
  const total = quote.pilot.proposal.pricing.totalCents;
  ok(quote.estimated && quote.pricing.totalCents===total1 && await err(() => step(quinn,s1,'approve',{total})), 'higher quote waits for the customer');
  ok(await err(() => step(ids.alice,s1,'approve',{total:total-1})), 'stale quote cannot be approved');
  await step(ids.alice,s1,'approve',{total});
  const w1 = await one('select * from public.orders where id=$1',[s1.id]);
  ok(w1.pricing.totalCents > total1 && after.payment_status === 'authorized', `weigh-in raises the price (${total1} -> ${w1.pricing.totalCents}) while the hold waits to be captured`);
  // The payment function captures the hold and charges the difference with the saved card.
  await asService(() => db.query(`select public.stripe_record_payment($1)`, [{ paymentIntentId: 'pi_1', status: 'succeeded', capturableCents: 0, capturedCents: total1 }]));
  ok((await one(`select payment_status, balance_due_cents from public.orders where id=$1`, [s1.id])).payment_status === 'balance_due', 'a failed or missing top-up shows a balance due');
  await asService(() => db.query(`select public.stripe_record_payment($1)`, [{ orderId: s1.id, kind: 'balance', paymentIntentId: 'pi_2', status: 'succeeded', amountCents: w1.pricing.totalCents - total1, capturedCents: w1.pricing.totalCents - total1, methodLabel: 'Visa •••• 4242' }]));
  const paid = await one(`select payment_status, amount_paid_cents, balance_due_cents, paid_at from public.orders where id=$1`, [s1.id]);
  ok(paid.payment_status === 'paid' && paid.amount_paid_cents === w1.pricing.totalCents && paid.balance_due_cents === 0 && !!paid.paid_at, 'captured hold plus top-up equals the final price');
  await asService(() => db.query(`select public.stripe_record_payment($1)`, [{ paymentIntentId: 'pi_1', refundedCents: 500, autoRefundedCents: 0 }]));
  ok((await one(`select payment_status from public.orders where id=$1`, [s1.id])).payment_status === 'partially_refunded', 'a goodwill refund by support is shown and never charged again');

  // Lower final price: the app refunds the difference itself (auto refund), which keeps the order "paid".
  const s2 = await as(ids.alice, async () => (await one(`select public.place_order($1) o`, [{ ...orderPayload(qlid, [{ itemId: qLb, qty: 20 }], { useCredit: false, tipCents: 0 }), paymentId: null, paymentMode: 'stripe' }])).o);
  await asService(() => db.query(`select public.stripe_record_payment($1)`, [{ orderId: s2.id, paymentIntentId: 'pi_3', status: 'requires_capture', amountCents: s2.pricing.totalCents, capturableCents: s2.pricing.totalCents }]));
  for (const st of ['confirmed', 'driver_to_pickup', 'picked_up']) await advance(quinn,s2,st,admin);
  const w2 = await as(quinn, async () => (await one(`select public.set_order_weight($1, 16) o`, [s2.id])).o);
  await asService(() => db.query(`select public.stripe_record_payment($1)`, [{ paymentIntentId: 'pi_3', status: 'succeeded', capturableCents: 0, capturedCents: w2.pricing.totalCents }]));
  ok((await one(`select payment_status, amount_held_cents from public.orders where id=$1`, [s2.id])).payment_status === 'paid', `lighter load: only the final ${w2.pricing.totalCents} cents is captured and the rest released`);

  // Customer cancels before payment: promo and credit come back, laundry is never told.
  const s3 = await as(ids.alice, async () => (await one(`select public.place_order($1) o`, [{ ...orderPayload(qlid, [{ itemId: qItem, qty: 4 }], { promoCode: 'CRISP5', tipCents: 0 }), paymentId: null, paymentMode: 'stripe' }])).o);
  await as(ids.alice, () => db.query(`select public.cancel_order($1, 'Changed my mind')`, [s3.id]));
  const prof3 = await one(`select used_promos from public.profiles where id=$1`, [ids.alice]);
  ok((await one(`select status from public.orders where id=$1`, [s3.id])).status === 'cancelled' && !prof3.used_promos.includes('CRISP5'), 'cancelling an unpaid order gives the promo code back');

  // Unpaid orders expire.
  const s4 = await as(ids.alice, async () => (await one(`select public.place_order($1) o`, [{ ...orderPayload(qlid, [{ itemId: qItem, qty: 4 }], { tipCents: 0 }), paymentId: null, paymentMode: 'stripe' }])).o);
  await db.query(`update public.orders set payment_expires_at = now() - interval '1 minute' where id=$1`, [s4.id]);
  const expired = await as(ids.alice, async () => (await one(`select public.expire_my_unpaid_orders() n`)).n);
  ok(expired === 1 && (await one(`select status, cancel_reason from public.orders where id=$1`, [s4.id])).cancel_reason === 'Payment was not completed', 'orders left unpaid are cancelled when checkout expires');

  // Cash on delivery.
  const cashErr = await as(ids.alice, () => err(() => db.query(`select public.place_order($1)`, [{ ...orderPayload(qlid, [{ itemId: qItem, qty: 50 }], { tipCents: 0, useCredit: false }), paymentId: null, paymentMode: 'cash' }])));
  ok((cashErr || '').includes('Cash is available for orders up to'), 'cash orders above the $250 limit are refused');
  const c1 = await as(ids.alice, async () => (await one(`select public.place_order($1) o`, [{ ...orderPayload(qlid, [{ itemId: qItem, qty: 3 }], { tipCents: 0 }), paymentId: null, paymentMode: 'cash' }])).o);
  ok(c1.status === 'placed' && c1.payment_status === 'cash_due' && c1.payment_label === 'Cash on delivery', 'cash orders go straight to the laundry');
  for (const st of ['confirmed', 'driver_to_pickup', 'picked_up', 'processing', 'ready', 'out_for_delivery', 'delivered']) await advance(quinn,c1,st,admin);
  const cash = await one(`select payment_status, amount_paid_cents, pricing from public.orders where id=$1`, [c1.id]);
  ok(cash.payment_status === 'cash_collected' && cash.amount_paid_cents === cash.pricing.totalCents, 'delivering a cash order records the cash collected');
  await as(admin, () => db.query(`select public.admin_mark_cash($1, false)`, [c1.id]));
  ok((await one(`select payment_status from public.orders where id=$1`, [c1.id])).payment_status === 'cash_due', 'admins can correct a cash record');

  const list = await as(admin, async () => (await one(`select public.admin_payments(50) p`)).p);
  ok(list.length >= 3 && list.some((x) => x.number === s1.number), `admins see the payments list (${list.length} payments)`);
  const statsPay = await as(admin, async () => (await one(`select public.admin_payment_settings() s`)).s);
  ok(statsPay.stats.collected30dCents > 0, `payment stats: ${statsPay.stats.collected30dCents} cents collected in 30 days`);
  await as(admin, () => db.query(`select public.admin_save_payment_settings('{"cashEnabled": false, "methods": {"amazon_pay": false}}')`));
  ok((await one(`select public.payment_config() c`)).c.methods.amazon_pay === false && (await one(`select public.payment_config() c`)).c.cash === false, 'admins switch payment methods and cash on or off');
  ok(((await as(admin, () => err(() => db.query(`select public.admin_save_payment_settings('{"stripeEnabled": false}')`)))) || '').includes('at least one way to pay'), 'admins cannot leave customers with no way to pay');
  await asService(() => db.query(`select public.stripe_clear_connection()`));
  const cleared = await one(`select public.payment_config() c`);
  ok(cleared.c.stripe === false && cleared.c.demo === true && (await asService(async () => (await one(`select public.stripe_server_config() c`)).c)).secretKey === null, 'disconnecting Stripe deletes the keys and keeps a way to pay');

  const sameDay = () => as(ids.alice, async () => (await one('select public.place_order($1) o',
    [orderPayload(qlid, [{ itemId: qItem, qty: 3 }], { delivery: { date: tomorrow, window: '17:00-19:00' } })])).o);
  await as(quinn, () => db.query("update public.laundries set turnaround_hrs=6,service_zips='{38103}',service_rules='No leather' where id=$1",[qlid]));
  ok((await err(sameDay))?.includes('ZIP'), 'orders outside partner ZIP codes are refused');
  await as(quinn, () => db.query("update public.laundries set service_zips='{11215}' where id=$1",[qlid]));
  ok((await err(sameDay))?.includes('Same-day'), 'same-day returns require explicit capacity');
  await as(quinn, () => db.query("update public.laundries set same_day_limit=1,cutoff_hour=9 where id=$1",[qlid]));
  ok((await err(sameDay))?.includes('Same-day'), 'pickup ending after cutoff cannot return same day');
  await as(quinn, () => db.query("update public.laundries set cutoff_hour=11 where id=$1",[qlid]));
  const lastSlot = await sameDay();
  ok(lastSlot.pilot.rules==='No leather' && (await err(sameDay))?.includes('Same-day'), 'rules saved and last same-day slot cannot be booked twice');
  await as(ids.alice, () => db.query("select public.cancel_order($1,'Changed plans')",[lastSlot.id]));
  ok((await one('select public.same_day_available($1,$2) available',[qlid,tomorrow])).available,'cancellation restores capacity');

  await require('./drivers.cjs')({ db, one, as, ids, quinn, admin, signup, orderPayload, qlid, qItem, ok, err, advance, step });
  // Controlled local pilot. Alternate dispatchers and exercise both directions of repricing.
  for (let i = 0; i < 10; i++) {
    const dispatcher = i % 2 ? quinn : admin;
    const sample = await as(ids.alice, async () => (await one('select public.place_order($1) o',
      [orderPayload(qlid, [{ itemId: qLb, qty: 15 }], { useCredit: false })])).o);
    for (const st of ['confirmed', 'driver_to_pickup', 'picked_up']) await advance(quinn, sample, st, dispatcher);
    const result = await as(quinn, async () => (await one('select public.set_order_weight($1,$2) o', [sample.id, 11+i])).o);
    if (result.pilot.proposal) {
      ok(await err(() => advance(quinn, sample, 'processing')), 'cleaning blocked until approval');
      await step(ids.alice, sample, 'approve', { total: result.pilot.proposal.pricing.totalCents });
    }
    for (const st of ['processing', 'ready', 'out_for_delivery', 'delivered']) await advance(quinn, sample, st, dispatcher);
    await step(ids.alice, sample, 'complete');
    const final = await one('select pilot,actual_weight_lb,estimated from public.orders where id=$1', [sample.id]);
    ok(!final.estimated && +final.actual_weight_lb===11+i && final.pilot.completedAt && final.pilot.events.length===(i>4 ? 8 : 7),
      `controlled pilot order ${i+1} completed with ${11+i} lb and all custody records`);
  }

  console.log(failures ? `\n${failures} FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error('ERROR', e.message, e.where ?? '', e.position ?? '');
  process.exit(1);
});
