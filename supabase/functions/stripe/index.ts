// Crisply payments: Stripe Checkout, payment holds, final capture, refunds and webhooks.
//
// Deploy once (and again after any change to this file):
//   npx supabase functions deploy stripe --no-verify-jwt --project-ref <your-project-ref>
//
// Routes
//   POST /functions/v1/stripe           { action, ... }  called by the app with the user's login token
//   POST /functions/v1/stripe/webhook   called by Stripe; the Stripe-Signature header is verified
//
// Keys: the super admin pastes the Stripe secret key in Admin > Payments. It is stored encrypted
// in Supabase Vault and read here through the service role. This function then creates the
// Stripe webhook and the payment-method configuration itself, so nothing else needs copying.
//
// No imports on purpose: only fetch and Web Crypto, so this file runs on Supabase (Deno) and in
// the Node test suite (supabase/tests/stripe-function.test.mjs).

export const STRIPE_VERSION = '2026-11-18.endive';
const STRIPE_API = 'https://api.stripe.com/v1';
/** Stripe's minimum charge in USD cents. */
const MIN_CHARGE = 50;
const METHOD_KEYS = ['card', 'apple_pay', 'google_pay', 'cashapp', 'amazon_pay', 'link'];
export const WEBHOOK_EVENTS = [
  'checkout.session.completed',
  'checkout.session.expired',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'payment_intent.amount_capturable_updated',
  'payment_intent.succeeded',
  'payment_intent.payment_failed',
  'payment_intent.canceled',
  'charge.refunded',
  'charge.refund.updated',
  'charge.dispute.created',
  'charge.dispute.updated',
  'charge.dispute.closed',
];

type Json = Record<string, any>;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

class StripeError extends Error {
  status: number;
  code?: string;
  raw?: Json;
  constructor(message: string, status: number, code?: string, raw?: Json) {
    super(message);
    this.status = status;
    this.code = code;
    this.raw = raw;
  }
}

const env = (k: string): string | undefined => {
  const g = globalThis as any;
  return g.Deno?.env?.get?.(k) ?? g.process?.env?.[k];
};

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: Json) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const money = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/* ----------------------------- Supabase ----------------------------- */

const supabaseUrl = () => (env('SUPABASE_URL') ?? '').replace(/\/+$/, '');

/** Reads a key from the new JSON key lists (SUPABASE_SECRET_KEYS) or the legacy single key. */
function pickKey(listName: string, legacyName: string): string | undefined {
  const raw = env(listName);
  if (raw) {
    try {
      const o = JSON.parse(raw);
      const v = o?.default ?? Object.values(o ?? {})[0];
      if (typeof v === 'string' && v) return v;
    } catch {
      if (raw.startsWith('sb_')) return raw;
    }
  }
  return env(legacyName) || undefined;
}
const serviceKey = () => pickKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
const publicKey = () => pickKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY') ?? serviceKey();
/** New sb_ keys go on the apikey header only; legacy JWT keys also need the Authorization header. */
const keyHeaders = (k: string): Record<string, string> => (k.startsWith('eyJ') ? { apikey: k, Authorization: `Bearer ${k}` } : { apikey: k });

async function rpc<T = any>(fn: string, args: Json = {}): Promise<T> {
  const key = serviceKey();
  if (!supabaseUrl() || !key) throw new HttpError(500, 'The payment function is missing its Supabase settings.');
  const res = await fetch(`${supabaseUrl()}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { ...keyHeaders(key), 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }
  if (!res.ok) throw new HttpError(res.status >= 500 ? 500 : 400, data?.message ?? `Database error (${res.status})`);
  return data as T;
}

async function currentUser(req: Request): Promise<{ id: string; email: string }> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token || !token.startsWith('eyJ')) throw new HttpError(401, 'Please log in to continue.');
  const res = await fetch(`${supabaseUrl()}/auth/v1/user`, { headers: { apikey: publicKey() ?? '', Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new HttpError(401, 'Your session has expired. Please log in again.');
  const u = await res.json();
  if (!u?.id) throw new HttpError(401, 'Your session has expired. Please log in again.');
  return { id: u.id, email: u.email ?? '' };
}

/* ------------------------------ Stripe ------------------------------ */

/** Stripe's form encoding: nested objects as a[b][c]=v, arrays as a[0]=v. */
export function formEncode(params: Json, prefix = ''): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) {
      v.forEach((item, i) => {
        if (item !== null && typeof item === 'object') out.push(...formEncode(item, `${key}[${i}]`));
        else out.push(`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(String(item))}`);
      });
    } else if (typeof v === 'object') out.push(...formEncode(v, key));
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out;
}

async function stripe(secret: string, method: 'GET' | 'POST' | 'DELETE', path: string, params?: Json, idempotencyKey?: string): Promise<Json> {
  const qs = params ? formEncode(params).join('&') : '';
  const headers: Record<string, string> = { Authorization: `Bearer ${secret}`, 'Stripe-Version': STRIPE_VERSION };
  if (method === 'POST') headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey.slice(0, 255);
  const res = await fetch(`${STRIPE_API}${path}${method !== 'POST' && qs ? `?${qs}` : ''}`, { method, headers, body: method === 'POST' ? qs : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new StripeError(e.message ?? `Stripe returned ${res.status}`, res.status, e.code, e);
  }
  return data;
}

const isMissing = (e: unknown) => e instanceof StripeError && (e.code === 'resource_missing' || e.status === 404);
export const modeOf = (secret: string) => (secret.includes('_live_') ? 'live' : 'test');

interface Config {
  secretKey: string | null;
  webhookSecret: string | null;
  settings: Json;
}

async function loadConfig(): Promise<Config> {
  const c = await rpc<Json>('stripe_server_config');
  return { secretKey: c?.secretKey || null, webhookSecret: c?.webhookSecret || null, settings: c?.settings ?? {} };
}

const BRANDS: Record<string, string> = { visa: 'Visa', mastercard: 'Mastercard', amex: 'Amex', discover: 'Discover', diners: 'Diners Club', jcb: 'JCB', unionpay: 'UnionPay' };

/** A short label for the way the customer paid, from a charge's payment_method_details or a PaymentMethod. */
export function describeMethod(pm?: Json): { type?: string; label?: string } {
  if (!pm?.type) return {};
  if (pm.type === 'card') {
    const c = pm.card ?? {};
    const base = c.last4 ? `${BRANDS[c.brand] ?? cap(c.brand ?? 'Card')} •••• ${c.last4}` : BRANDS[c.brand] ?? 'Card';
    const wallet = c.wallet?.type;
    if (wallet === 'apple_pay') return { type: 'apple_pay', label: `Apple Pay · ${base}` };
    if (wallet === 'google_pay') return { type: 'google_pay', label: `Google Pay · ${base}` };
    if (wallet === 'link') return { type: 'link', label: `Link · ${base}` };
    return { type: 'card', label: base };
  }
  if (pm.type === 'cashapp') return { type: 'cashapp', label: pm.cashapp?.cashtag ? `Cash App Pay · ${pm.cashapp.cashtag}` : 'Cash App Pay' };
  if (pm.type === 'amazon_pay') return { type: 'amazon_pay', label: 'Amazon Pay' };
  if (pm.type === 'link') return { type: 'link', label: 'Link' };
  return { type: pm.type, label: cap(String(pm.type).replace(/_/g, ' ')) };
}

/** Turns a PaymentIntent (with latest_charge expanded) into a payments row update. */
async function intentRecord(secret: string, pi: Json, extra: Json = {}): Promise<Json> {
  const charge = pi.latest_charge && typeof pi.latest_charge === 'object' ? pi.latest_charge : null;
  const refunded = Number(charge?.amount_refunded ?? 0);
  let auto = 0;
  if (refunded > 0) {
    const list = await stripe(secret, 'GET', '/refunds', { payment_intent: pi.id, limit: 100 });
    auto = (list.data ?? [])
      .filter((r: Json) => r.metadata?.crisply_auto === '1' && r.status !== 'failed' && r.status !== 'canceled')
      .reduce((a: number, r: Json) => a + Number(r.amount ?? 0), 0);
  }
  const m = describeMethod(charge?.payment_method_details);
  return {
    ...extra,
    paymentIntentId: pi.id,
    status: pi.status,
    amountCents: pi.amount,
    capturableCents: pi.status === 'requires_capture' ? Number(pi.amount_capturable ?? 0) : 0,
    capturedCents: Number(pi.amount_received ?? 0),
    refundedCents: refunded,
    autoRefundedCents: Math.min(auto, refunded),
    methodType: m.type,
    methodLabel: m.label,
    paymentMethodId: typeof pi.payment_method === 'string' ? pi.payment_method : pi.payment_method?.id,
    receiptUrl: charge?.receipt_url ?? undefined,
    failureMessage: pi.last_payment_error?.message ?? null,
    livemode: !!pi.livemode,
  };
}

const orderContext = (orderId: unknown, userId: string | null) => {
  if (typeof orderId !== 'string' || !orderId) throw new HttpError(400, 'Order not found.');
  return rpc<Json>('stripe_order_context', { p_order_id: orderId, p_user: userId });
};
const inMode = (rows: Json[], mode: string) => rows.filter((r) => r.provider === 'stripe' && !!r.livemode === (mode === 'live'));
const sum = (rows: Json[], f: (r: Json) => number) => rows.reduce((a, r) => a + f(r), 0);

/** Pulls the latest state of every Stripe payment on the order and saves it. Returns the refreshed order. */
async function syncPayments(secret: string, ctx: Json, mode: string): Promise<Json> {
  let order = ctx.order;
  for (const row of inMode(ctx.payments ?? [], mode)) {
    if (row.status === 'expired' || (row.status === 'canceled' && !row.captured_cents)) continue;
    try {
      let rec: Json | null = null;
      if (row.stripe_payment_intent_id) {
        const pi = await stripe(secret, 'GET', `/payment_intents/${row.stripe_payment_intent_id}`, { expand: ['latest_charge'] });
        rec = await intentRecord(secret, pi, { id: row.id });
      } else if (row.stripe_checkout_session_id) {
        const s = await stripe(secret, 'GET', `/checkout/sessions/${row.stripe_checkout_session_id}`, { expand: ['payment_intent', 'payment_intent.latest_charge'] });
        rec = s.payment_intent && typeof s.payment_intent === 'object' ? await intentRecord(secret, s.payment_intent, { id: row.id }) : { id: row.id, status: s.status === 'expired' ? 'expired' : 'open' };
      }
      if (rec) order = (await rpc<Json>('stripe_record_payment', { p: rec })).order ?? order;
    } catch (e) {
      if (!isMissing(e)) throw e;
    }
  }
  return order;
}

async function ensureCustomer(secret: string, mode: string, customer: Json): Promise<string> {
  const existing = customer?.stripeCustomers?.[mode];
  if (existing) {
    try {
      const c = await stripe(secret, 'GET', `/customers/${existing}`);
      if (!c.deleted) return existing;
    } catch (e) {
      if (!isMissing(e)) throw e;
    }
  }
  const c = await stripe(secret, 'POST', '/customers', { email: customer.email || undefined, name: customer.name || undefined, metadata: { user_id: customer.id } });
  await rpc('stripe_set_customer', { p_user: customer.id, p_mode: mode, p_customer_id: c.id });
  return c.id;
}

const normalizeOrigin = (v: unknown): string => {
  if (typeof v !== 'string' || !v.trim()) return '';
  try {
    const u = new URL(v.trim());
    const local = /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
    return u.protocol === 'https:' || (u.protocol === 'http:' && local) ? u.origin : '';
  } catch {
    return '';
  }
};
/** Only the app's own deep links (or Expo Go during development) are allowed as a return target. */
const appReturn = (v: unknown) => (typeof v === 'string' && v.length < 400 && /^(crisply|exp|exps):\/\/\S*$/i.test(v) ? v : '');

/* ------------------------------ Actions ----------------------------- */

/** Opens a Stripe Checkout page for an unpaid order (a hold) or for a balance due (a charge). */
async function createCheckout(secret: string, mode: string, cfg: Config, ctx: Json, body: Json, req: Request) {
  if (ctx.role !== 'customer') throw new HttpError(403, 'Only the customer can pay for this order.');
  const o = ctx.order;
  if (o.payment_mode !== 'stripe') throw new HttpError(400, 'This order is not paid online.');
  let kind: 'checkout' | 'balance';
  let amount: number;
  if (o.status === 'awaiting_payment') {
    kind = 'checkout';
    amount = Math.max(0, Number(o.pricing?.totalCents ?? 0) - Number(o.amount_held_cents ?? 0) - Number(o.amount_paid_cents ?? 0));
  } else if (o.payment_status === 'balance_due' && Number(o.balance_due_cents) > 0) {
    kind = 'balance';
    amount = Number(o.balance_due_cents);
  } else {
    throw new HttpError(400, o.status === 'cancelled' ? 'This order was cancelled.' : 'There is nothing to pay on this order right now.');
  }
  if (amount < MIN_CHARGE) throw new HttpError(400, 'The amount is too small to pay online.');

  const site = normalizeOrigin(cfg.settings.site_url) || normalizeOrigin(body.siteUrl) || normalizeOrigin(req.headers.get('origin'));
  if (!site) throw new HttpError(400, 'Payments need the website address. An admin can add it in Admin > Payments.');
  const app = appReturn(body.appReturnUrl);
  const back = (status: string) => `${site}/payment-return?order=${encodeURIComponent(o.id)}&status=${status}${app ? `&app=${encodeURIComponent(app)}` : ''}`;
  const customer = await ensureCustomer(secret, mode, ctx.customer);
  const weighed = (o.lines ?? []).some((l: Json) => l.unit === 'lb') && o.estimated;
  const message =
    kind === 'balance'
      ? `This pays the remaining balance on order ${o.number}.`
      : weighed
        ? 'We place a hold for this estimate. After your laundry is weighed you pay only the final amount and the rest of the hold is released. Cancel free before pickup.'
        : `We place a hold now and charge it once ${o.laundry_name} confirms your order. Cancel free before pickup.`;
  const params: Json = {
    mode: 'payment',
    customer,
    client_reference_id: o.id,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: amount,
          product_data: {
            name: kind === 'balance' ? `Remaining balance, order ${o.number}` : `Laundry order ${o.number}`,
            description: `${o.laundry_name}, pickup ${o.pickup?.date ?? ''}`.trim(),
          },
        },
      },
    ],
    payment_intent_data: {
      capture_method: kind === 'checkout' ? 'manual' : 'automatic',
      setup_future_usage: 'off_session',
      description: `Crisply order ${o.number}`,
      metadata: { order_id: o.id, order_number: o.number, kind },
    },
    metadata: { order_id: o.id, kind },
    expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
    success_url: `${back('success')}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: back('cancel'),
    submit_type: kind === 'checkout' ? 'book' : 'pay',
    custom_text: { submit: { message } },
    locale: 'auto',
  };
  if (cfg.settings.pmc_id) params.payment_method_configuration = cfg.settings.pmc_id;

  let session: Json;
  try {
    session = await stripe(secret, 'POST', '/checkout/sessions', params);
  } catch (e) {
    if (!params.payment_method_configuration || !(e instanceof StripeError) || !/payment_method_configuration|configuration/i.test(e.message)) throw e;
    delete params.payment_method_configuration;
    session = await stripe(secret, 'POST', '/checkout/sessions', params);
  }
  await rpc('stripe_record_payment', {
    p: { orderId: o.id, kind, status: 'open', amountCents: amount, checkoutSessionId: session.id, checkoutUrl: session.url, checkoutExpiresAt: new Date(session.expires_at * 1000).toISOString(), livemode: !!session.livemode },
  });
  // Older unpaid checkout pages for this order stop working, so the order cannot be paid twice.
  for (const r of inMode(ctx.payments ?? [], mode)) {
    if (r.status !== 'open' || !r.stripe_checkout_session_id || r.stripe_checkout_session_id === session.id) continue;
    try {
      await stripe(secret, 'POST', `/checkout/sessions/${r.stripe_checkout_session_id}/expire`);
      await rpc('stripe_record_payment', { p: { id: r.id, status: 'expired' } });
    } catch {
      /* already completed or expired */
    }
  }
  return { url: session.url, sessionId: session.id, kind, amountCents: amount };
}

/**
 * Makes the money match the order. Captures holds once the price is final, releases what is not
 * needed, refunds anything collected above the final price, and charges any remainder with the
 * payment method saved at checkout. Safe to call any number of times: every Stripe call uses an
 * idempotency key derived from the order's state.
 */
export async function settle(secret: string, mode: string, ctx: Json, site = ''): Promise<Json> {
  const order0 = await syncPayments(secret, ctx, mode);
  let fresh = await orderContext(order0.id, null);
  const o = fresh.order;
  if (o.payment_mode !== 'stripe') return { order: o, actions: [] };
  const ended = o.status === 'cancelled' || o.status === 'declined';
  const priceFinal = !o.estimated && !['awaiting_payment', 'placed'].includes(o.status);
  if (!ended && !priceFinal) return { order: o, actions: [], waiting: true };

  const rows = inMode(fresh.payments ?? [], mode);
  // Paid in the other mode (for example a test order still open after switching to live): leave it alone.
  if (!rows.length && (fresh.payments ?? []).some((r: Json) => r.provider === 'stripe')) return { order: o, actions: [], waiting: true };
  const due = ended ? 0 : Math.max(0, Number(o.pricing?.totalCents ?? 0));
  const captured = sum(rows, (r) => Number(r.captured_cents));
  const auto = sum(rows, (r) => Math.min(Number(r.auto_refunded_cents), Number(r.refunded_cents)));
  let need = due - captured + auto;
  const tag = `${o.id}-${due}`;
  const actions: string[] = [];
  const problems: string[] = [];

  // 1. Capture holds, largest first. Whatever is not needed is released.
  const holds = rows.filter((r) => r.status === 'requires_capture' && r.capturable_cents > 0).sort((a, b) => b.capturable_cents - a.capturable_cents);
  for (const h of holds) {
    const take = Math.min(Math.max(need, 0), Number(h.capturable_cents));
    try {
      if (take >= MIN_CHARGE) {
        await stripe(secret, 'POST', `/payment_intents/${h.stripe_payment_intent_id}/capture`, { amount_to_capture: take }, `capture-${h.stripe_payment_intent_id}-${take}`);
        need -= take;
        actions.push(`captured ${take}`);
      } else {
        await stripe(secret, 'POST', `/payment_intents/${h.stripe_payment_intent_id}/cancel`, { cancellation_reason: ended ? 'requested_by_customer' : 'abandoned' }, `release-${h.stripe_payment_intent_id}`);
        actions.push(`released ${h.capturable_cents}`);
      }
    } catch (e) {
      problems.push((e as Error).message);
    }
  }

  // 2. Refund anything collected above the final price (newest payment first).
  if (need < 0) {
    let left = -need;
    const paidRows = rows.filter((r) => Number(r.captured_cents) - Number(r.refunded_cents) > 0).reverse();
    for (const r of paidRows) {
      const amt = Math.min(left, Number(r.captured_cents) - Number(r.refunded_cents));
      if (amt <= 0) continue;
      try {
        await stripe(
          secret,
          'POST',
          '/refunds',
          { payment_intent: r.stripe_payment_intent_id, amount: amt, reason: 'requested_by_customer', metadata: { crisply_auto: '1', order_id: o.id, why: ended ? 'cancelled' : 'final_price' } },
          `refund-${r.stripe_payment_intent_id}-${tag}-${amt}`,
        );
        left -= amt;
        actions.push(`refunded ${amt}`);
      } catch (e) {
        problems.push((e as Error).message);
      }
      if (left <= 0) break;
    }
    need = 0;
  }

  // 3. Charge any remainder with the saved payment method.
  let newFailure = false;
  if (!ended && need >= MIN_CHARGE) {
    const pm = [...rows].reverse().find((r) => r.stripe_payment_method_id)?.stripe_payment_method_id;
    const customer = fresh.customer?.stripeCustomers?.[mode];
    if (pm && customer) {
      try {
        const pi = await stripe(
          secret,
          'POST',
          '/payment_intents',
          {
            amount: need,
            currency: 'usd',
            customer,
            payment_method: pm,
            off_session: true,
            confirm: true,
            description: `Crisply order ${o.number}: final amount`,
            metadata: { order_id: o.id, order_number: o.number, kind: 'balance' },
            // Required by Stripe when it picks payment methods automatically; nobody is redirected off-session.
            ...(site ? { return_url: `${site}/payment-return?order=${encodeURIComponent(o.id)}` } : {}),
            expand: ['latest_charge'],
          },
          // Same key while the price and remainder are unchanged: a declined card is not retried on every check.
          `balance-${tag}-${need}`,
        );
        await rpc('stripe_record_payment', { p: await intentRecord(secret, pi, { orderId: o.id, kind: 'balance' }) });
        actions.push(`charged ${need}`);
      } catch (e) {
        const pi = e instanceof StripeError ? e.raw?.payment_intent : undefined;
        if (pi?.id) {
          newFailure = !rows.some((r) => r.stripe_payment_intent_id === pi.id);
          await rpc('stripe_record_payment', { p: { ...(await intentRecord(secret, pi, { orderId: o.id, kind: 'balance' })), capturedCents: 0, capturableCents: 0 } });
        } else newFailure = true;
        problems.push((e as Error).message);
      }
    } else newFailure = !rows.some((r) => r.kind === 'balance');
  }

  fresh = await orderContext(o.id, null);
  const order = await syncPayments(secret, fresh, mode);
  if (newFailure && order.payment_status === 'balance_due') {
    await rpc('stripe_notify', {
      p_order_id: order.id,
      p_title: 'Payment needed',
      p_body: `We could not charge the remaining ${money(Number(order.balance_due_cents))} for order ${order.number}. Open the order to pay it.`,
    });
  }
  return { order, actions, problems };
}

async function upsertPmc(secret: string, pmcId: string, methods: Json): Promise<Json> {
  const prefs: Json = {};
  const cardsOn = methods?.card !== false;
  for (const k of METHOD_KEYS) {
    const off = methods?.[k] === false || ((k === 'apple_pay' || k === 'google_pay') && !cardsOn);
    prefs[k] = { display_preference: { preference: off ? 'off' : 'on' } };
  }
  if (pmcId) {
    try {
      return await stripe(secret, 'POST', `/payment_method_configurations/${pmcId}`, prefs);
    } catch (e) {
      if (!isMissing(e)) throw e;
    }
  }
  return await stripe(secret, 'POST', '/payment_method_configurations', { name: 'Crisply checkout', ...prefs });
}

/** Creates (or reuses) the webhook endpoint pointing at this function. Returns its signing secret when new. */
async function ensureWebhook(secret: string, keep: { endpointId: string; haveSecret: boolean } | null): Promise<{ id: string; url: string; secret?: string }> {
  const url = `${supabaseUrl()}/functions/v1/stripe/webhook`;
  const list = await stripe(secret, 'GET', '/webhook_endpoints', { limit: 100 });
  const mine = (list.data ?? []).filter((e: Json) => e.url === url);
  const current = keep?.haveSecret ? mine.find((e: Json) => e.id === keep.endpointId) : undefined;
  for (const e of mine) {
    if (e.id !== current?.id) await stripe(secret, 'DELETE', `/webhook_endpoints/${e.id}`).catch(() => undefined);
  }
  if (current) {
    await stripe(secret, 'POST', `/webhook_endpoints/${current.id}`, { enabled_events: WEBHOOK_EVENTS, disabled: false });
    return { id: current.id, url };
  }
  const created = await stripe(secret, 'POST', '/webhook_endpoints', {
    url,
    enabled_events: WEBHOOK_EVENTS,
    description: 'Crisply app (managed from Admin > Payments)',
    api_version: STRIPE_VERSION,
  });
  return { id: created.id, url, secret: created.secret };
}

const accountName = (a: Json) => a?.settings?.dashboard?.display_name || a?.business_profile?.name || a?.email || a?.id || '';

async function adminConnect(cfg: Config, body: Json) {
  const secret = String(body.secretKey ?? '').trim();
  if (!/^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/.test(secret)) {
    throw new HttpError(400, 'Paste your Stripe secret key. It starts with sk_test_ (test mode) or sk_live_ (live mode).');
  }
  let account: Json;
  try {
    account = await stripe(secret, 'GET', '/account');
  } catch (e) {
    throw new HttpError(400, e instanceof StripeError && e.status === 401 ? 'Stripe did not accept this key. Copy it again from Stripe > Developers > API keys.' : `Stripe: ${(e as Error).message}`);
  }
  const mode = modeOf(secret);
  const same = cfg.settings.account_id === account.id && cfg.settings.mode === mode;
  const warnings: string[] = [];
  let pmcId = '';
  try {
    pmcId = (await upsertPmc(secret, same ? cfg.settings.pmc_id : '', cfg.settings.methods)).id;
  } catch (e) {
    warnings.push(`Your payment method choices could not be saved in Stripe (${(e as Error).message}). Checkout will show the methods switched on in your Stripe Dashboard.`);
  }
  let hook: { id: string; url: string; secret?: string } | null = null;
  try {
    hook = await ensureWebhook(secret, same ? { endpointId: cfg.settings.webhook_endpoint_id, haveSecret: !!cfg.webhookSecret } : null);
  } catch (e) {
    warnings.push(`The Stripe webhook could not be created (${(e as Error).message}). Payments still work: the app checks Stripe directly.`);
  }
  await rpc('stripe_save_connection', {
    p: {
      secretKey: secret,
      ...(hook?.secret ? { webhookSecret: hook.secret } : {}),
      accountId: account.id,
      accountName: accountName(account),
      accountCountry: account.country ?? '',
      chargesEnabled: !!account.charges_enabled,
      pmcId,
      webhookEndpointId: hook?.id ?? '',
      webhookUrl: hook?.url ?? '',
      siteUrl: normalizeOrigin(body.siteUrl),
    },
  });
  return { ok: true, mode, accountName: accountName(account), warnings };
}

async function adminSync(cfg: Config) {
  if (!cfg.secretKey) throw new HttpError(400, 'Connect your Stripe account first.');
  const warnings: string[] = [];
  let pmcId = cfg.settings.pmc_id ?? '';
  try {
    pmcId = (await upsertPmc(cfg.secretKey, pmcId, cfg.settings.methods)).id;
  } catch (e) {
    warnings.push(`Payment method choices could not be saved in Stripe: ${(e as Error).message}`);
  }
  let account: Json | null = null;
  try {
    account = await stripe(cfg.secretKey, 'GET', '/account');
  } catch (e) {
    warnings.push(`Stripe account check failed: ${(e as Error).message}`);
  }
  let hook: { id: string; url: string; secret?: string } | null = null;
  try {
    hook = await ensureWebhook(cfg.secretKey, { endpointId: cfg.settings.webhook_endpoint_id, haveSecret: !!cfg.webhookSecret });
  } catch (e) {
    warnings.push(`Webhook check failed: ${(e as Error).message}`);
  }
  await rpc('stripe_update_status', {
    p: {
      pmcId,
      ...(account ? { chargesEnabled: !!account.charges_enabled, accountName: accountName(account) } : {}),
      ...(hook ? { webhookEndpointId: hook.id, webhookUrl: hook.url } : {}),
      ...(hook?.secret ? { webhookSecret: hook.secret } : {}),
    },
  });
  return { ok: true, warnings };
}

async function adminDisconnect(cfg: Config) {
  if (cfg.secretKey && cfg.settings.webhook_endpoint_id) {
    await stripe(cfg.secretKey, 'DELETE', `/webhook_endpoints/${cfg.settings.webhook_endpoint_id}`).catch(() => undefined);
  }
  await rpc('stripe_clear_connection');
  return { ok: true };
}

/** A refund chosen by support (goodwill). It is never charged again by settle(). */
async function adminRefund(secret: string, mode: string, ctx: Json, body: Json) {
  const o = ctx.order;
  const amount = Math.round(Number(body.amountCents));
  const rows = inMode(ctx.payments ?? [], mode).filter((r) => Number(r.captured_cents) - Number(r.refunded_cents) > 0).reverse();
  const available = sum(rows, (r) => Number(r.captured_cents) - Number(r.refunded_cents));
  if (!(amount >= 1) || amount > available) throw new HttpError(400, available ? `You can refund up to ${money(available)} on this order.` : 'Nothing has been charged on this order yet.');
  const note = String(body.note ?? '').trim().slice(0, 300);
  let left = amount;
  for (const r of rows) {
    const amt = Math.min(left, Number(r.captured_cents) - Number(r.refunded_cents));
    if (amt <= 0) continue;
    await stripe(
      secret,
      'POST',
      '/refunds',
      { payment_intent: r.stripe_payment_intent_id, amount: amt, reason: 'requested_by_customer', metadata: { order_id: o.id, crisply_reason: 'support', note } },
      `support-refund-${r.stripe_payment_intent_id}-${r.refunded_cents}-${amt}`,
    );
    left -= amt;
    if (left <= 0) break;
  }
  const order = await syncPayments(secret, await orderContext(o.id, null), mode);
  await rpc('stripe_notify', {
    p_order_id: o.id,
    p_title: 'Refund on its way',
    p_body: `We refunded ${money(amount)} for order ${o.number}${note ? `: ${note}` : '.'} It can take 5 to 10 business days to show on your statement.`,
  });
  return { order };
}

async function listMethods(secret: string, mode: string, me: Json) {
  const cus = me?.stripeCustomers?.[mode];
  if (!cus) return { methods: [] };
  try {
    const list = await stripe(secret, 'GET', `/customers/${cus}/payment_methods`, { limit: 20 });
    return {
      methods: (list.data ?? []).map((pm: Json) => ({
        id: pm.id,
        ...describeMethod(pm),
        exp: pm.card?.exp_month ? `${String(pm.card.exp_month).padStart(2, '0')}/${String(pm.card.exp_year).slice(-2)}` : undefined,
      })),
    };
  } catch (e) {
    if (isMissing(e)) return { methods: [] };
    throw e;
  }
}

async function detachMethod(secret: string, mode: string, me: Json, id: unknown) {
  const cus = me?.stripeCustomers?.[mode];
  if (typeof id !== 'string' || !cus) throw new HttpError(404, 'Payment method not found.');
  const pm = await stripe(secret, 'GET', `/payment_methods/${id}`);
  if (pm.customer !== cus) throw new HttpError(404, 'Payment method not found.');
  await stripe(secret, 'POST', `/payment_methods/${id}/detach`);
  return { ok: true };
}

/* ------------------------------ Webhook ----------------------------- */

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const sameText = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
};

/** Checks a Stripe-Signature header (t=...,v1=...) against the raw body. */
export async function verifyStripeSignature(payload: string, header: string, secret: string, toleranceSec = 300, nowSec = Math.floor(Date.now() / 1000)) {
  const parts = header.split(',').map((p) => p.trim().split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v ?? '');
  if (!t || !sigs.length || Math.abs(nowSec - t) > toleranceSec) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${t}.${payload}`)));
  return sigs.some((s) => sameText(s, expected));
}

async function handleWebhook(req: Request): Promise<Response> {
  const payload = await req.text();
  const header = req.headers.get('stripe-signature') ?? '';
  const cfg = await loadConfig();
  const secrets = [cfg.webhookSecret, env('STRIPE_WEBHOOK_SECRET')].filter(Boolean) as string[];
  let valid = false;
  for (const s of secrets) if (await verifyStripeSignature(payload, header, s)) valid = true;
  if (!valid) return reply(400, { error: 'Invalid signature' });

  const event = JSON.parse(payload);
  const obj = event.data?.object ?? {};
  let orderId: string | null = obj.metadata?.order_id ?? (obj.object === 'checkout.session' ? obj.client_reference_id : null) ?? null;
  if (!orderId) {
    const piId = obj.object === 'payment_intent' ? obj.id : typeof obj.payment_intent === 'string' ? obj.payment_intent : obj.payment_intent?.id;
    if (piId) orderId = (await rpc<string | null>('stripe_order_for_intent', { p_payment_intent: piId })) || null;
  }

  if (orderId && cfg.secretKey && !!event.livemode === (modeOf(cfg.secretKey) === 'live')) {
    const secret = cfg.secretKey;
    const mode = modeOf(secret);
    let ctx: Json | null = null;
    try {
      ctx = await orderContext(orderId, null);
    } catch {
      ctx = null; // an order we do not know (another app on the same Stripe account)
    }
    if (ctx) {
      // Track Stripe objects for this order that were not saved yet (for example after a timeout).
      if (obj.object === 'checkout.session' && !(ctx.payments ?? []).some((r: Json) => r.stripe_checkout_session_id === obj.id)) {
        await rpc('stripe_record_payment', { p: { orderId, kind: obj.metadata?.kind === 'balance' ? 'balance' : 'checkout', status: 'open', amountCents: obj.amount_total ?? 0, checkoutSessionId: obj.id, livemode: !!obj.livemode } });
      }
      if (obj.object === 'payment_intent' && !(ctx.payments ?? []).some((r: Json) => r.stripe_payment_intent_id === obj.id) && obj.metadata?.kind === 'balance') {
        const pi = await stripe(secret, 'GET', `/payment_intents/${obj.id}`, { expand: ['latest_charge'] });
        await rpc('stripe_record_payment', { p: await intentRecord(secret, pi, { orderId, kind: 'balance' }) });
      }
      await syncPayments(secret, await orderContext(orderId, null), mode);
      if (event.type === 'checkout.session.expired') await rpc('stripe_expire_order', { p_order_id: orderId });
      if (String(event.type).startsWith('charge.dispute.')) {
        await rpc('stripe_set_dispute', {
          p_order_id: orderId,
          p: { id: obj.id, status: obj.status, reason: obj.reason, amountCents: obj.amount, evidenceDueBy: obj.evidence_details?.due_by ? obj.evidence_details.due_by * 1000 : null },
        });
      }
    }
  }
  await rpc('stripe_record_event', { p_id: event.id, p_type: event.type, p_order_id: orderId, p_livemode: !!event.livemode });
  return reply(200, { received: true });
}

/* ------------------------------- Router ------------------------------ */

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    // Allow whatever headers this Supabase client version sends (the request still needs a valid login).
    const asked = req.headers.get('access-control-request-headers');
    return new Response('ok', { headers: { ...cors, ...(asked ? { 'Access-Control-Allow-Headers': asked } : {}) } });
  }
  try {
    const path = new URL(req.url).pathname.replace(/\/+$/, '');
    if (path.endsWith('/webhook')) {
      if (req.method !== 'POST') return reply(405, { error: 'Use POST' });
      return await handleWebhook(req);
    }
    if (req.method !== 'POST') return reply(405, { error: 'Use POST' });
    const body: Json = await req.json().catch(() => ({}));
    const action = String(body.action ?? '');
    const user = await currentUser(req);
    const me = await rpc<Json>('stripe_user_context', { p_user: user.id });
    if (!me || me.suspended) throw new HttpError(403, 'This account cannot make payments.');
    const cfg = await loadConfig();

    if (action.startsWith('admin_')) {
      if (me.role !== 'admin') throw new HttpError(403, 'Only Crisply admins can do this.');
      if (action === 'admin_connect') return reply(200, await adminConnect(cfg, body));
      if (action === 'admin_sync') return reply(200, await adminSync(cfg));
      if (action === 'admin_disconnect') return reply(200, await adminDisconnect(cfg));
      if (action === 'admin_refund') {
        if (!cfg.secretKey) throw new HttpError(400, 'Connect your Stripe account first.');
        return reply(200, await adminRefund(cfg.secretKey, modeOf(cfg.secretKey), await orderContext(body.orderId, user.id), body));
      }
      throw new HttpError(400, 'Unknown action.');
    }

    if (!cfg.secretKey) throw new HttpError(400, 'Online payments are not set up yet.');
    const secret = cfg.secretKey;
    const mode = modeOf(secret);
    switch (action) {
      case 'checkout': {
        if (!cfg.settings.stripe_enabled) throw new HttpError(400, 'Online payment is switched off right now. Please choose another way to pay.');
        return reply(200, await createCheckout(secret, mode, cfg, await orderContext(body.orderId, user.id), body, req));
      }
      case 'sync': {
        const order = await syncPayments(secret, await orderContext(body.orderId, user.id), mode);
        return reply(200, { status: order.status, paymentStatus: order.payment_status });
      }
      case 'settle': {
        const site = normalizeOrigin(cfg.settings.site_url) || normalizeOrigin(req.headers.get('origin'));
        const res = await settle(secret, mode, await orderContext(body.orderId, user.id), site);
        return reply(200, { status: res.order.status, paymentStatus: res.order.payment_status, actions: res.actions, problems: res.problems ?? [], waiting: !!res.waiting });
      }
      case 'methods':
        return reply(200, await listMethods(secret, mode, me));
      case 'detach':
        return reply(200, await detachMethod(secret, mode, me, body.paymentMethodId));
      default:
        throw new HttpError(400, 'Unknown action.');
    }
  } catch (e) {
    if (e instanceof HttpError) return reply(e.status, { error: e.message });
    if (e instanceof StripeError) return reply(e.status >= 500 ? 502 : 400, { error: e.message });
    console.error(e);
    return reply(500, { error: 'Something went wrong with the payment. Please try again.' });
  }
}

const deno = (globalThis as any).Deno;
if (deno?.serve) deno.serve(handle);
