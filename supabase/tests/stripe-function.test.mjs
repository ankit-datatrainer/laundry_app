// End-to-end test of the "stripe" Edge Function. Run: npm run test:payments
//
// The real function file runs under Node against:
//   - the real database (supabase/setup.sql on PGlite, as in db.test.cjs), reached through a fake
//     PostgREST/Auth layer, and
//   - a simulated Stripe API that behaves like Stripe for the calls the function makes
//     (Checkout Sessions, PaymentIntents with manual capture, refunds, webhooks, idempotency).
// Then it walks every money path: connect, checkout, signed webhook, weigh-in capture,
// top-up charge, partial release, cancellation, support refund and a declined card.
import { PGlite } from '@electric-sql/pglite';
import { createHmac, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failures++;
};

const SUPABASE_URL = 'https://proj.supabase.test';
process.env.SUPABASE_URL = SUPABASE_URL;
process.env.SUPABASE_SECRET_KEYS = JSON.stringify({ default: 'sb_secret_test' });
process.env.SUPABASE_PUBLISHABLE_KEYS = JSON.stringify({ default: 'sb_publishable_test' });

/* ------------------------------ database ----------------------------- */
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, banned_until timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create schema storage;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(bucket_id text,name text);
  create schema vault;
  create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, secret text, description text, created_at timestamptz default now());
  create function vault.create_secret(new_secret text, new_name text default null, new_description text default '') returns uuid
    language sql as $$ insert into vault.secrets (name, secret, description) values (new_name, new_secret, new_description) returning id $$;
  create function vault.update_secret(secret_id uuid, new_secret text default null, new_name text default null, new_description text default null) returns void
    language sql as $$ update vault.secrets set secret = coalesce(new_secret, secret), name = coalesce(new_name, name) where id = secret_id $$;
  create view vault.decrypted_secrets as select id, name, secret as decrypted_secret, description, created_at from vault.secrets;
`);
await db.exec(readFileSync(join(here, '..', 'setup.sql'), 'utf8'));

const users = {
  alice: { id: '11111111-1111-1111-1111-111111111111', email: 'alice@test.dev', meta: { name: 'Alice Park', role: 'customer' } },
  eve: { id: '44444444-4444-4444-4444-444444444444', email: 'eve@test.dev', meta: { name: 'Eve Snoop' } },
  quinn: { id: '77777777-7777-7777-7777-777777777777', email: 'quinn@test.dev', meta: { name: 'Quinn Partner', role: 'partner' } },
  admin: { id: '55555555-5555-5555-5555-555555555555', email: 'admin@crisply.com', meta: { name: 'Crisply Admin' } },
};
for (const u of Object.values(users)) await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [u.id, u.email, u.meta]);
const tokenOf = (u) => `eyJ.test.${u.id}`;

let busy = Promise.resolve();
const serial = (fn) => (busy = busy.then(fn, fn));
const as = (uid, fn) =>
  serial(async () => {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${uid ? 'authenticated' : 'service_role'};`);
    try {
      return await fn();
    } finally {
      await db.exec('reset role');
    }
  });
const one = async (q, p) => (await db.query(q, p)).rows[0];

/* ---------------------------- fake Stripe ---------------------------- */
const decode = (body) => {
  const out = {};
  for (const pair of (body || '').split('&').filter(Boolean)) {
    const [k, v = ''] = pair.split('=').map(decodeURIComponent);
    const path = k.replace(/\]/g, '').split('[');
    let cur = out;
    path.forEach((p, i) => {
      if (i === path.length - 1) cur[p] = v;
      else cur = cur[p] ??= {};
    });
  }
  return out;
};
const stripe = {
  n: 0,
  id(prefix) {
    return `${prefix}_${++this.n}`;
  },
  account: { id: 'acct_test', object: 'account', country: 'US', charges_enabled: true, settings: { dashboard: { display_name: 'Crisply Test' } } },
  pmcs: {},
  hooks: {},
  customers: {},
  sessions: {},
  intents: {},
  refunds: [],
  idem: {},
  calls: [],
  declineOffSession: false,
};
const charge = (pi, details) => ({ id: stripe.id('ch'), object: 'charge', amount: pi.amount, amount_refunded: 0, receipt_url: `https://pay.stripe.com/receipts/${pi.id}`, payment_method_details: details });
const piView = (pi) => ({ ...pi, latest_charge: pi.latest_charge });
const err = (status, message, code, extra = {}) => ({ status, body: { error: { message, code, type: status === 402 ? 'card_error' : 'invalid_request_error', ...extra } } });

function stripeRoute(method, path, params) {
  const seg = path.replace(/^\/v1\//, '').split('/');
  if (seg[0] === 'account') return { body: stripe.account };
  if (seg[0] === 'payment_method_configurations') {
    if (seg[1]) {
      if (!stripe.pmcs[seg[1]]) return err(404, 'No such configuration', 'resource_missing');
      Object.assign(stripe.pmcs[seg[1]], params);
      return { body: stripe.pmcs[seg[1]] };
    }
    const pmc = { id: stripe.id('pmc'), object: 'payment_method_configuration', ...params };
    stripe.pmcs[pmc.id] = pmc;
    return { body: pmc };
  }
  if (seg[0] === 'webhook_endpoints') {
    if (method === 'GET') return { body: { data: Object.values(stripe.hooks) } };
    if (method === 'DELETE') {
      delete stripe.hooks[seg[1]];
      return { body: { id: seg[1], deleted: true } };
    }
    if (seg[1]) return { body: Object.assign(stripe.hooks[seg[1]], params) };
    const hook = { id: stripe.id('we'), object: 'webhook_endpoint', url: params.url, enabled_events: Object.values(params.enabled_events), secret: `whsec_${randomBytes(12).toString('hex')}` };
    stripe.hooks[hook.id] = hook;
    return { body: hook };
  }
  if (seg[0] === 'customers') {
    if (seg[2] === 'payment_methods') return { body: { data: [] } };
    if (seg[1]) return stripe.customers[seg[1]] ? { body: stripe.customers[seg[1]] } : err(404, 'No such customer', 'resource_missing');
    const c = { id: stripe.id('cus'), object: 'customer', email: params.email, metadata: params.metadata };
    stripe.customers[c.id] = c;
    return { body: c };
  }
  if (seg[0] === 'checkout' && seg[1] === 'sessions') {
    const id = seg[2];
    if (!id) {
      const s = {
        id: stripe.id('cs_test'),
        object: 'checkout.session',
        url: '',
        status: 'open',
        livemode: false,
        payment_intent: null,
        expires_at: Number(params.expires_at),
        amount_total: Number(params.line_items[0].price_data.unit_amount),
        client_reference_id: params.client_reference_id,
        metadata: params.metadata,
        params,
      };
      s.url = `https://checkout.stripe.com/c/pay/${s.id}`;
      stripe.sessions[s.id] = s;
      return { body: s };
    }
    const s = stripe.sessions[id];
    if (!s) return err(404, 'No such session', 'resource_missing');
    if (seg[3] === 'expire') {
      if (s.status !== 'open') return err(400, 'Session is not open');
      s.status = 'expired';
      return { body: s };
    }
    const pi = s.payment_intent ? stripe.intents[s.payment_intent] : null;
    return { body: { ...s, payment_intent: pi ? piView(pi) : null } };
  }
  if (seg[0] === 'payment_intents') {
    const id = seg[1];
    if (!id) {
      // Off-session top-up charge with the saved payment method.
      const pi = { id: stripe.id('pi'), object: 'payment_intent', amount: Number(params.amount), currency: 'usd', customer: params.customer, payment_method: params.payment_method, metadata: params.metadata, livemode: false };
      if (stripe.declineOffSession) {
        Object.assign(pi, { status: 'requires_payment_method', amount_capturable: 0, amount_received: 0, latest_charge: null, last_payment_error: { message: 'Your card was declined.' } });
        stripe.intents[pi.id] = pi;
        return err(402, 'Your card was declined.', 'card_declined', { payment_intent: pi });
      }
      Object.assign(pi, { status: 'succeeded', amount_capturable: 0, amount_received: pi.amount, latest_charge: charge(pi, { type: 'card', card: { brand: 'visa', last4: '4242' } }) });
      stripe.intents[pi.id] = pi;
      return { body: piView(pi) };
    }
    const pi = stripe.intents[id];
    if (!pi) return err(404, 'No such payment_intent', 'resource_missing');
    if (seg[2] === 'capture') {
      if (pi.status !== 'requires_capture') return err(400, 'This PaymentIntent could not be captured because it has a status of ' + pi.status);
      const amt = Number(params.amount_to_capture ?? pi.amount_capturable);
      if (amt > pi.amount_capturable) return err(400, 'Amount to capture is greater than the amount capturable');
      Object.assign(pi, { status: 'succeeded', amount_received: amt, amount_capturable: 0 });
      return { body: piView(pi) };
    }
    if (seg[2] === 'cancel') {
      if (pi.status === 'succeeded') return err(400, 'Cannot cancel a succeeded PaymentIntent');
      Object.assign(pi, { status: 'canceled', amount_capturable: 0 });
      return { body: piView(pi) };
    }
    return { body: piView(pi) };
  }
  if (seg[0] === 'refunds') {
    if (method === 'GET') return { body: { data: stripe.refunds.filter((r) => r.payment_intent === params.payment_intent) } };
    const pi = stripe.intents[params.payment_intent];
    const amt = Number(params.amount);
    if (!pi || pi.amount_received - pi.latest_charge.amount_refunded < amt) return err(400, 'Refund amount is greater than unrefunded amount');
    const r = { id: stripe.id('re'), object: 'refund', amount: amt, payment_intent: pi.id, status: 'succeeded', metadata: params.metadata ?? {} };
    stripe.refunds.push(r);
    pi.latest_charge.amount_refunded += amt;
    return { body: r };
  }
  return err(404, `Unrecognized request URL (${method} ${path})`);
}

/** The customer finishing the Stripe Checkout page. */
function completeSession(id, details = { type: 'card', card: { brand: 'visa', last4: '4242' } }) {
  const s = stripe.sessions[id];
  const manual = s.params.payment_intent_data.capture_method === 'manual';
  const pi = {
    id: stripe.id('pi'),
    object: 'payment_intent',
    amount: s.amount_total,
    currency: 'usd',
    status: manual ? 'requires_capture' : 'succeeded',
    amount_capturable: manual ? s.amount_total : 0,
    amount_received: manual ? 0 : s.amount_total,
    payment_method: stripe.id('pm'),
    metadata: s.params.payment_intent_data.metadata,
    livemode: false,
  };
  pi.latest_charge = charge(pi, details);
  stripe.intents[pi.id] = pi;
  Object.assign(s, { status: 'complete', payment_intent: pi.id });
  return pi;
}

/* --------------------- fetch: Stripe, PostgREST, Auth --------------------- */
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  const respond = (status, body) => new Response(body === undefined ? '' : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  if (url.host === 'api.stripe.com') {
    if (headers.get('Stripe-Version') !== '2026-11-18.endive') return respond(400, { error: { message: 'missing Stripe-Version' } });
    if (!/^Bearer (sk|rk)_test_/.test(headers.get('Authorization') ?? '')) return respond(401, { error: { message: 'Invalid API Key provided' } });
    const params = method === 'POST' ? decode(init.body) : decode(url.search.slice(1));
    stripe.calls.push({ method, path: url.pathname, params, idem: headers.get('Idempotency-Key') });
    const key = headers.get('Idempotency-Key');
    if (key && stripe.idem[key]) return respond(stripe.idem[key].status ?? 200, stripe.idem[key].body);
    const res = stripeRoute(method, url.pathname, params);
    if (key) stripe.idem[key] = res;
    return respond(res.status ?? 200, res.body);
  }
  if (url.origin === SUPABASE_URL && url.pathname === '/auth/v1/user') {
    const token = (headers.get('Authorization') ?? '').replace('Bearer ', '');
    const u = Object.values(users).find((x) => tokenOf(x) === token);
    return u ? respond(200, { id: u.id, email: u.email }) : respond(401, { message: 'invalid JWT' });
  }
  if (url.origin === SUPABASE_URL && url.pathname.startsWith('/rest/v1/rpc/')) {
    if (headers.get('apikey') !== 'sb_secret_test' || headers.get('Authorization')) return respond(401, { message: 'service key expected on the apikey header' });
    const fn = url.pathname.split('/').pop();
    const args = JSON.parse(init.body || '{}');
    const names = Object.keys(args);
    try {
      const row = await as(null, () => one(`select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`, names.map((n) => args[n])));
      return respond(200, row?.r ?? null);
    } catch (e) {
      return respond(400, { message: e.message });
    }
  }
  return respond(404, { message: `unexpected fetch ${url}` });
};

const { handle, verifyStripeSignature, formEncode, describeMethod } = await import(pathToFileURL(join(here, '..', 'functions', 'stripe', 'index.ts')).href);
const call = async (user, body, origin = 'https://crisply.example.com') => {
  const res = await handle(new Request(`${SUPABASE_URL}/functions/v1/stripe`, { method: 'POST', headers: { Authorization: `Bearer ${tokenOf(user)}`, 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};
const webhookSecret = () => Object.values(stripe.hooks)[0]?.secret;
const sendEvent = async (type, object, secret = webhookSecret()) => {
  const payload = JSON.stringify({ id: stripe.id('evt'), object: 'event', type, livemode: false, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex');
  const res = await handle(new Request(`${SUPABASE_URL}/functions/v1/stripe/webhook`, { method: 'POST', headers: { 'Stripe-Signature': `t=${t},v1=${sig}` }, body: payload }));
  return res.status;
};
const order = (id) => one(`select * from public.orders where id=$1`, [id]);

/* ------------------------------- helpers ------------------------------ */
ok(formEncode({ a: { b: [{ c: 1 }, 'x'] }, n: null }).join('&') === 'a%5Bb%5D%5B0%5D%5Bc%5D=1&a%5Bb%5D%5B1%5D=x', 'Stripe form encoding handles nested objects and arrays');
ok(describeMethod({ type: 'card', card: { brand: 'visa', last4: '4242', wallet: { type: 'apple_pay' } } }).label === 'Apple Pay · Visa •••• 4242', 'Apple Pay payments are labelled with the card');
ok(describeMethod({ type: 'cashapp', cashapp: { cashtag: '$alice' } }).label === 'Cash App Pay · $alice' && describeMethod({ type: 'amazon_pay' }).label === 'Amazon Pay', 'Cash App Pay and Amazon Pay are labelled');
{
  const t = 1_800_000_000;
  const sig = createHmac('sha256', 'whsec_abc').update(`${t}.{"a":1}`).digest('hex');
  ok(await verifyStripeSignature('{"a":1}', `t=${t},v1=${sig}`, 'whsec_abc', 300, t + 10), 'a correctly signed webhook is accepted');
  ok(!(await verifyStripeSignature('{"a":2}', `t=${t},v1=${sig}`, 'whsec_abc', 300, t + 10)), 'a tampered webhook body is rejected');
  ok(!(await verifyStripeSignature('{"a":1}', `t=${t},v1=${sig}`, 'whsec_abc', 300, t + 1000)), 'an old (replayed) webhook is rejected');
}

/* ------------------------------ connect ------------------------------ */
ok((await call(users.alice, { action: 'admin_connect', secretKey: 'sk_test_' + 'a'.repeat(24) })).status === 403, 'customers cannot connect Stripe');
ok((await call(users.admin, { action: 'admin_connect', secretKey: 'pk_test_123' })).body.error?.includes('secret key'), 'a publishable key is refused with a clear message');
ok((await call(users.admin, { action: 'admin_connect', secretKey: 'sk_live_' + 'b'.repeat(24) })).body.error?.includes('did not accept'), 'a key Stripe rejects is refused');
const connected = await call(users.admin, { action: 'admin_connect', secretKey: 'sk_test_' + 'c'.repeat(24), siteUrl: 'https://crisply.example.com/' });
ok(connected.status === 200 && connected.body.mode === 'test' && connected.body.accountName === 'Crisply Test' && !connected.body.warnings.length, 'admin connects Stripe with a test key');
const hook = Object.values(stripe.hooks)[0];
ok(Object.keys(stripe.hooks).length === 1 && hook.url === `${SUPABASE_URL}/functions/v1/stripe/webhook` && hook.enabled_events.includes('checkout.session.completed'), 'the webhook endpoint is created automatically');
const pmc = Object.values(stripe.pmcs)[0];
ok(pmc?.cashapp?.display_preference?.preference === 'on' && pmc?.amazon_pay?.display_preference?.preference === 'on' && pmc?.google_pay?.display_preference?.preference === 'on', 'card, Apple Pay, Google Pay, Cash App Pay and Amazon Pay are switched on in Stripe');
const settings = await one(`select * from public.payment_settings`);
ok(settings.stripe_enabled && settings.site_url === 'https://crisply.example.com' && settings.webhook_endpoint_id === hook.id, 'connection saved with the website address and webhook');
ok((await one(`select decrypted_secret from vault.decrypted_secrets where name='crisply_stripe_webhook_secret'`)).decrypted_secret === hook.secret, 'the webhook signing secret is stored in Vault');
await as(users.admin.id, () => db.query(`select public.admin_save_payment_settings('{"methods": {"amazon_pay": false}}')`));
const synced = await call(users.admin, { action: 'admin_sync' });
ok(synced.status === 200 && stripe.pmcs[pmc.id].amazon_pay.display_preference.preference === 'off' && Object.keys(stripe.hooks).length === 1, 'turning a method off in the admin updates Stripe (and keeps one webhook)');
await as(users.admin.id, () => db.query(`select public.admin_save_payment_settings('{"methods": {"card": false}}')`));
await call(users.admin, { action: 'admin_sync' });
ok(stripe.pmcs[pmc.id].apple_pay.display_preference.preference === 'off' && stripe.pmcs[pmc.id].google_pay.display_preference.preference === 'off', 'with cards off, Apple Pay and Google Pay are switched off in Stripe too');
await as(users.admin.id, () => db.query(`select public.admin_save_payment_settings('{"methods": {"amazon_pay": true, "card": true}}')`));
await call(users.admin, { action: 'admin_sync' });

/* ------------------------- customer pays online ------------------------- */
await as(users.alice.id, () => db.query(`insert into public.addresses (id, label, line1, city, state, zip) values ('a_alice', 'Home', '10 Test St', 'Brooklyn', 'NY', '11215')`));
const lid = await as(users.quinn.id, async () => (await one(`select public.register_laundry($1) id`, [{
  name: 'Quinn Clean', city: 'Brooklyn', state: 'NY', zip: '11211', turnaroundHrs: 24, minOrderCents: 1000, deliveryFeeCents: 399, freeDeliveryOverCents: 4500,
  hours: [{ day: 1, open: '07:00', close: '21:00' }], services: [{ category: 'wash_fold', name: 'Wash & Fold', priceCents: 200, unit: 'lb' }, { category: 'dry_clean', name: 'Shirt', priceCents: 500, unit: 'item' }],
}])).id);
const svc = async (unit) => (await one(`select id from public.services where laundry_id=$1 and unit=$2`, [lid, unit])).id;
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const place = (lines, extra = {}) =>
  as(users.alice.id, async () => (await one(`select public.place_order($1) o`, [{
    laundryId: lid, lines, speed: 'standard', pickup: { date: day(1), window: '09:00-11:00' }, delivery: { date: day(3), window: '17:00-19:00' },
    addressId: 'a_alice', paymentMode: 'stripe', tipCents: 0, useCredit: false, ...extra,
  }])).o);
const { advance, step } = (await import('./pilot.cjs')).default(db, as);
const status = (o,s) => advance(users.quinn.id,o,s);
const approve = async (o,quote) => {
  ok((await call(users.quinn, { action: 'settle', orderId: o.id })).body.waiting === true, 'higher price cannot be captured before approval');
  await step(users.alice.id,o,'approve',{total:quote.pilot.proposal.pricing.totalCents});
  return order(o.id);
};
const weigh = (o, lb) => as(users.quinn.id, async () => (await one(`select public.set_order_weight($1, $2) o`, [o.id, lb])).o);

const o1 = await place([{ itemId: await svc('lb'), qty: 15 }]);
ok((await call(users.eve, { action: 'checkout', orderId: o1.id })).body.error === 'Order not found.', "nobody can pay for someone else's order");
const co = await call(users.alice, { action: 'checkout', orderId: o1.id, appReturnUrl: 'crisply://payment-return' });
const s1 = stripe.sessions[co.body.sessionId];
ok(co.status === 200 && co.body.url === s1?.url && co.body.amountCents === o1.pricing.totalCents, `checkout page created for the estimate (${o1.pricing.totalCents} cents)`);
ok(s1.params.payment_intent_data.capture_method === 'manual' && s1.params.payment_intent_data.setup_future_usage === 'off_session' && s1.params.payment_method_configuration === pmc.id, 'Checkout places a hold, saves the payment method and uses the admin method choices');
ok(s1.params.success_url.startsWith(`https://crisply.example.com/payment-return?order=${o1.id}&status=success&app=crisply%3A%2F%2Fpayment-return`) && s1.params.success_url.endsWith('{CHECKOUT_SESSION_ID}'), 'Stripe sends the customer back to the website, which returns to the app');
ok(s1.params.submit_type === 'book' && s1.params.custom_text.submit.message.includes('weighed'), 'the Stripe page explains the hold and weigh-in');
const evil = await call(users.alice, { action: 'checkout', orderId: o1.id, appReturnUrl: 'https://evil.example/steal' });
ok(!stripe.sessions[evil.body.sessionId].params.success_url.includes('evil'), 'only the app itself can be a return target');
ok(stripe.sessions[co.body.sessionId].status === 'expired', 'opening a new checkout expires the older one, so nobody pays twice');

const pi1 = completeSession(evil.body.sessionId);
ok((await sendEvent('checkout.session.completed', { ...stripe.sessions[evil.body.sessionId], payment_intent: pi1.id }, 'whsec_wrong')) === 400, 'a webhook with a bad signature is rejected');
ok((await order(o1.id)).status === 'awaiting_payment', 'nothing changes from an unsigned webhook');
ok((await sendEvent('checkout.session.completed', { ...stripe.sessions[evil.body.sessionId], payment_intent: pi1.id })) === 200, 'the signed webhook is accepted');
let r1 = await order(o1.id);
ok(r1.status === 'placed' && r1.payment_status === 'authorized' && r1.amount_held_cents === o1.pricing.totalCents && r1.payment_label === 'Visa •••• 4242', 'payment hold confirmed: the order goes to the laundry');
ok((await one(`select last_webhook_at from public.payment_settings`)).last_webhook_at !== null, 'webhook health is recorded for the admin');

// Settling before the price is final changes nothing.
ok((await call(users.alice, { action: 'settle', orderId: o1.id })).body.waiting === true, 'no capture before the laundry has weighed the order');
for (const s of ['confirmed', 'driver_to_pickup', 'picked_up']) await status(o1, s);
const w1 = await approve(o1, await weigh(o1, 18.4));
const settled1 = await call(users.quinn, { action: 'settle', orderId: o1.id });
r1 = await order(o1.id);
const topUp = Object.values(stripe.intents).find((p) => p.metadata?.kind === 'balance' && p.metadata.order_id === o1.id);
ok(settled1.status === 200 && stripe.intents[pi1.id].amount_received === o1.pricing.totalCents && topUp?.amount === w1.pricing.totalCents - o1.pricing.totalCents, `heavier load: hold captured and ${w1.pricing.totalCents - o1.pricing.totalCents} cents charged to the saved card`);
ok(r1.payment_status === 'paid' && r1.amount_paid_cents === w1.pricing.totalCents && r1.amount_held_cents === 0, 'the order is fully paid at the final price');
const topUpCall = stripe.calls.find((c) => c.method === 'POST' && c.path === '/v1/payment_intents' && c.params.metadata?.order_id === o1.id);
ok(topUpCall?.params.off_session === 'true' && topUpCall?.params.confirm === 'true' && topUpCall?.params.return_url?.startsWith('https://crisply.example.com/payment-return'), 'the top-up is charged off-session to the saved method, with a return address as Stripe requires');
const again = await call(users.alice, { action: 'settle', orderId: o1.id });
ok(again.body.actions.length === 0 && Object.values(stripe.intents).filter((p) => p.metadata?.order_id === o1.id && p.metadata.kind === 'balance').length === 1, 'settling again does nothing (no double charges)');

// Lighter load: capture part of the hold, release the rest.
const o2 = await place([{ itemId: await svc('lb'), qty: 20 }]);
const co2 = await call(users.alice, { action: 'checkout', orderId: o2.id });
const pi2 = completeSession(co2.body.sessionId, { type: 'cashapp', cashapp: { cashtag: '$alice' } });
await call(users.alice, { action: 'sync', orderId: o2.id });
ok((await order(o2.id)).status === 'placed', 'returning from Stripe confirms the payment even without a webhook');
for (const s of ['confirmed', 'driver_to_pickup', 'picked_up']) await status(o2, s);
const w2 = await weigh(o2, 14);
await call(users.quinn, { action: 'settle', orderId: o2.id });
const r2 = await order(o2.id);
ok(stripe.intents[pi2.id].amount_received === w2.pricing.totalCents && r2.payment_status === 'paid' && r2.payment_label === 'Cash App Pay · $alice', `lighter load paid with Cash App Pay: only ${w2.pricing.totalCents} of ${o2.pricing.totalCents} cents captured`);

// Itemised order: captured when the laundry confirms.
const o3 = await place([{ itemId: await svc('item'), qty: 4 }]);
const co3 = await call(users.alice, { action: 'checkout', orderId: o3.id });
const pi3 = completeSession(co3.body.sessionId, { type: 'amazon_pay' });
await call(users.alice, { action: 'sync', orderId: o3.id });
await status(o3, 'confirmed');
await call(users.quinn, { action: 'settle', orderId: o3.id });
ok(stripe.intents[pi3.id].status === 'succeeded' && (await order(o3.id)).payment_status === 'paid', 'itemised order paid with Amazon Pay is charged when the laundry confirms');

// Tip added after delivery is charged with the saved method.
for (const s of ['driver_to_pickup', 'picked_up', 'processing', 'ready', 'out_for_delivery', 'delivered']) await status(o3, s);
await step(users.alice.id,o3,'complete');
await as(users.alice.id, () => db.query(`select public.rate_order($1, 5, 'Great', array[]::text[], 500)`, [o3.id]));
await call(users.alice, { action: 'settle', orderId: o3.id });
ok((await order(o3.id)).amount_paid_cents === o3.pricing.totalCents + 500, 'a tip added after delivery is charged');

// Cancelled before pickup: hold released, nothing charged.
const o4 = await place([{ itemId: await svc('lb'), qty: 15 }]);
const co4 = await call(users.alice, { action: 'checkout', orderId: o4.id });
const pi4 = completeSession(co4.body.sessionId);
await call(users.alice, { action: 'sync', orderId: o4.id });
await as(users.alice.id, () => db.query(`select public.cancel_order($1, 'Plans changed')`, [o4.id]));
await call(users.alice, { action: 'settle', orderId: o4.id });
ok(stripe.intents[pi4.id].status === 'canceled' && (await order(o4.id)).payment_status === 'released', 'cancelling releases the hold: the customer pays nothing');

// Support refund, which is never charged again.
const refund = await call(users.admin, { action: 'admin_refund', orderId: o1.id, amountCents: 700, note: 'Sorry about the missing sock' });
const r1b = await order(o1.id);
ok(refund.status === 200 && r1b.payment_status === 'partially_refunded' && r1b.amount_refunded_cents === 700, 'admin refunds $7.00 to the card');
await call(users.alice, { action: 'settle', orderId: o1.id });
ok((await order(o1.id)).amount_paid_cents === w1.pricing.totalCents - 700, 'a support refund is not charged back by the next settle');
ok((await call(users.quinn, { action: 'admin_refund', orderId: o1.id, amountCents: 100 })).status === 403, 'laundries cannot issue refunds');
ok((await call(users.admin, { action: 'admin_refund', orderId: o1.id, amountCents: 999999 })).body.error?.includes('up to'), 'refunds cannot exceed what was paid');
ok((await as(users.alice.id, async () => (await db.query(`select title from public.notifications where order_id=$1 and title='Refund on its way'`, [o1.id])).rows.length)) === 1, 'the customer is told about the refund');

// Declined top-up: balance due, then paid through a new checkout.
const o5 = await place([{ itemId: await svc('lb'), qty: 12 }]);
const co5 = await call(users.alice, { action: 'checkout', orderId: o5.id });
completeSession(co5.body.sessionId);
await call(users.alice, { action: 'sync', orderId: o5.id });
for (const s of ['confirmed', 'driver_to_pickup', 'picked_up']) await status(o5, s);
const w5 = await approve(o5, await weigh(o5, 20));
stripe.declineOffSession = true;
await call(users.quinn, { action: 'settle', orderId: o5.id });
const r5 = await order(o5.id);
ok(r5.payment_status === 'balance_due' && r5.balance_due_cents === w5.pricing.totalCents - o5.pricing.totalCents, `a declined top-up leaves ${r5.balance_due_cents} cents due`);
ok((await as(users.alice.id, async () => (await db.query(`select 1 from public.notifications where order_id=$1 and title='Payment needed'`, [o5.id])).rows.length)) === 1, 'the customer is asked to pay the balance');
await call(users.alice, { action: 'settle', orderId: o5.id });
ok((await as(users.alice.id, async () => (await db.query(`select 1 from public.notifications where order_id=$1 and title='Payment needed'`, [o5.id])).rows.length)) === 1, 'the reminder is not repeated on every check');
stripe.declineOffSession = false;
const bal = await call(users.alice, { action: 'checkout', orderId: o5.id });
ok(bal.body.kind === 'balance' && bal.body.amountCents === r5.balance_due_cents && stripe.sessions[bal.body.sessionId].params.payment_intent_data.capture_method === 'automatic', 'the customer pays the balance on a Stripe page');
completeSession(bal.body.sessionId);
await call(users.alice, { action: 'sync', orderId: o5.id });
ok((await order(o5.id)).payment_status === 'paid', 'balance paid: order fully paid');

// Unpaid checkout expires.
const o6 = await place([{ itemId: await svc('item'), qty: 3 }]);
const co6 = await call(users.alice, { action: 'checkout', orderId: o6.id });
stripe.sessions[co6.body.sessionId].status = 'expired';
await sendEvent('checkout.session.expired', stripe.sessions[co6.body.sessionId]);
ok((await order(o6.id)).status === 'cancelled', 'an expired checkout cancels the unpaid order');

ok((await call(users.alice, { action: 'methods' })).status === 200, 'customers can list their saved payment methods');
const off = await call(users.admin, { action: 'admin_disconnect' });
ok(off.status === 200 && Object.keys(stripe.hooks).length === 0 && !(await one(`select public.payment_config() c`)).c.stripe, 'disconnecting removes the webhook and switches online payment off');

console.log(failures ? `\n${failures} FAILED` : '\nALL PAYMENT CHECKS PASSED');
process.exit(failures ? 1 : 0);
