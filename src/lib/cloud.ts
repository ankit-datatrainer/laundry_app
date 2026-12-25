/**
 * Supabase data layer: maps database rows to the app's types and wraps every remote call.
 * The store (src/store) calls these when cloud mode is on. All money and order-status
 * changes go through server functions defined in supabase/schema.sql.
 */
import type { RealtimeChannel } from '@supabase/supabase-js';

import type { Address, AppNotification, Laundry, Order, OrderPayment, OrderStatus, PaymentConfig, PaymentMethod, Review, ServiceItem, User } from './types';
import { supabase } from './supabase';

type Row = Record<string, any>;

const db = () => {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
};
const ms = (iso?: string | null) => (iso ? Date.parse(iso) : Date.now());
const undef = <T,>(v: T | null | undefined) => (v === null ? undefined : v);

/** Turns a Supabase/Postgres error into a sentence a customer can read. */
export function friendlyError(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e);
  if (/Invalid login credentials/i.test(msg)) return 'That email and password do not match. Please try again.';
  if (/already registered|already been registered|User already exists/i.test(msg)) return 'An account with this email already exists. Try signing in.';
  if (/Email not confirmed/i.test(msg)) return 'Please confirm your email first, or ask the app owner to turn off email confirmation in Supabase.';
  if (/Password should be/i.test(msg)) return 'Please use a stronger password (at least 8 characters).';
  if (/rate limit|too many/i.test(msg)) return 'Too many attempts. Please wait a minute and try again.';
  if (/Failed to fetch|Network request failed|fetch failed/i.test(msg)) return 'Cannot reach the server. Check your internet connection.';
  if (/relation .* does not exist|Could not find the (table|function)/i.test(msg)) return 'The database is not set up yet. Run supabase/setup.sql in the Supabase SQL Editor.';
  if (/banned/i.test(msg)) return 'This account has been suspended. Contact support@crisply.app for help.';
  if (/Email address .* is invalid/i.test(msg)) return 'Please use a real email address you can receive mail at.';
  if (/violates check constraint/i.test(msg)) return 'Some details are outside the allowed range. Please check the prices, fees and fields and try again.';
  if (/JWT expired|not authenticated/i.test(msg)) return 'Your session has expired. Please log in again.';
  return msg.replace(/^ERROR:\s*/i, '');
}

/** Background write failures are shown to the user as a toast (wired up in app/_layout.tsx). */
const errorListeners = new Set<(msg: string) => void>();
export const onCloudError = (fn: (msg: string) => void) => {
  errorListeners.add(fn);
  return () => void errorListeners.delete(fn);
};
export const emitCloudError = (msg: string) => errorListeners.forEach((fn) => fn(msg));

/* ------------------------------- mappers ------------------------------- */

export const toService = (r: Row): ServiceItem => ({
  id: r.id,
  category: r.category,
  name: r.name,
  description: undef(r.description),
  priceCents: r.price_cents,
  unit: r.unit,
  popular: !!r.popular,
  available: !!r.available,
});

export const toLaundry = (r: Row): Laundry => ({
  id: r.id,
  ownerId: undef(r.owner_id),
  name: r.name,
  tagline: r.tagline,
  about: r.about,
  neighborhood: r.neighborhood,
  address: r.address,
  city: r.city,
  state: r.state,
  zip: r.zip,
  phone: r.phone,
  distanceMi: Number(r.distance_mi),
  rating: Number(r.rating),
  reviewCount: r.review_count,
  priceLevel: r.price_level,
  serviceZips: r.service_zips,
  serviceRules: r.service_rules,
  sameDayLimit: r.same_day_limit,
  cutoffHour: r.cutoff_hour,
  turnaroundHrs: r.turnaround_hrs,
  expressAvailable: r.express_available,
  expressFeeCents: r.express_fee_cents,
  expressHrs: r.express_hrs,
  minOrderCents: r.min_order_cents,
  deliveryFeeCents: r.delivery_fee_cents,
  freeDeliveryOverCents: r.free_delivery_over_cents,
  tags: r.tags ?? [],
  eco: r.eco,
  acceptingOrders: r.accepting_orders,
  hours: r.hours ?? [],
  cover: r.cover,
  isNew: r.is_new,
  featured: r.featured,
  verified: r.verified ?? undefined,
  suspended: r.suspended ?? undefined,
  yearsInBusiness: r.years_in_business,
  ordersCompleted: r.orders_completed,
  createdAt: ms(r.created_at),
  services: ((r.services ?? []) as Row[]).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)).map(toService),
});

const cleanAddress = (a: Row): Address => ({
  id: a.id ?? '',
  label: a.label ?? 'Home',
  line1: a.line1 ?? '',
  line2: undef(a.line2),
  city: a.city ?? '',
  state: a.state ?? '',
  zip: a.zip ?? '',
  instructions: undef(a.instructions),
});

export const toOrder = (r: Row): Order => ({
  id: r.id,
  number: r.number,
  customerId: r.customer_id ?? '',
  customerName: r.customer_name,
  customerPhone: r.customer_phone,
  laundryId: r.laundry_id ?? '',
  laundryName: r.laundry_name,
  lines: (r.lines ?? []).map((l: Row) => ({ ...l, qty: Number(l.qty), priceCents: Number(l.priceCents) })),
  speed: r.speed,
  pickup: r.pickup,
  delivery: r.delivery,
  address: cleanAddress(r.address ?? {}),
  carePrefs: r.care_prefs,
  pricing: r.pricing,
  estimated: r.estimated,
  actualWeightLb: r.actual_weight_lb === null || r.actual_weight_lb === undefined ? undefined : Number(r.actual_weight_lb),
  promoCode: undef(r.promo_code),
  paymentLabel: r.payment_label,
  status: r.status,
  timeline: (r.timeline ?? []).map((t: Row) => ({ status: t.status, at: Number(t.at) })),
  createdAt: ms(r.created_at),
  driver: r.driver,
  pilot: r.pilot ?? undefined,
  rated: r.rated,
  simulated: r.simulated,
  issue: r.issue
    ? { kind: r.issue.kind, details: r.issue.details, at: Number(r.issue.at), resolved: !!r.issue.resolved, resolution: r.issue.resolution, creditCents: r.issue.creditCents, resolvedAt: r.issue.resolvedAt ? Number(r.issue.resolvedAt) : undefined }
    : undefined,
  cancelReason: undef(r.cancel_reason),
  paymentMode: r.payment_mode ?? undefined,
  paymentStatus: r.payment_status ?? undefined,
  amountHeldCents: r.amount_held_cents ?? undefined,
  amountPaidCents: r.amount_paid_cents ?? undefined,
  amountRefundedCents: r.amount_refunded_cents ?? undefined,
  balanceDueCents: r.balance_due_cents ?? undefined,
  paymentExpiresAt: r.payment_expires_at ? Date.parse(r.payment_expires_at) : undefined,
  dispute: r.dispute ?? undefined,
});

export const toPayment = (r: Row): OrderPayment => ({
  id: r.id,
  orderId: r.order_id,
  kind: r.kind,
  provider: r.provider,
  status: r.status,
  amountCents: r.amount_cents,
  capturableCents: r.capturable_cents,
  capturedCents: r.captured_cents,
  refundedCents: r.refunded_cents,
  methodType: undef(r.method_type),
  methodLabel: undef(r.method_label),
  receiptUrl: undef(r.receipt_url),
  failureMessage: undef(r.failure_message),
  paymentIntentId: undef(r.stripe_payment_intent_id),
  livemode: !!r.livemode,
  createdAt: ms(r.created_at),
});

/** Used until the payments update (supabase/payments.sql) is installed: test cards only, as before. */
export const LEGACY_PAYMENT_CONFIG: PaymentConfig = {
  stripe: false,
  cash: false,
  demo: true,
  cashMaxCents: 0,
  methods: { card: true, apple_pay: true, google_pay: true, cashapp: true, amazon_pay: true, link: true },
  mode: 'test',
};

export const toReview = (r: Row): Review => ({
  id: r.id,
  laundryId: r.laundry_id,
  orderId: undef(r.order_id),
  userId: undef(r.user_id),
  author: r.author,
  rating: r.rating,
  text: r.text,
  tags: r.tags ?? [],
  at: ms(r.created_at),
  reply: r.reply ? { text: r.reply.text, at: Number(r.reply.at) } : undefined,
});

export const toNotification = (r: Row): AppNotification => ({
  id: r.id,
  userId: r.user_id,
  kind: r.kind,
  title: r.title,
  body: r.body,
  at: ms(r.created_at),
  read: r.read,
  orderId: undef(r.order_id),
});

const toUser = (p: Row, addresses: Row[], payments: Row[]): User => ({
  id: p.id,
  name: p.name,
  email: p.email,
  phone: p.phone,
  passwordHash: '',
  role: p.role,
  driverAccount: !!p.driver_account,
  laundryId: undef(p.laundry_id),
  createdAt: ms(p.created_at),
  addresses: addresses.map(cleanAddress),
  defaultAddressId: undef(p.default_address_id),
  payments: payments.map((x): PaymentMethod => ({ id: x.id, brand: x.brand, last4: x.last4, exp: x.exp, holder: x.holder })),
  defaultPaymentId: undef(p.default_payment_id),
  carePrefs: p.care_prefs,
  notifPrefs: p.notif_prefs,
  favorites: p.favorites ?? [],
  creditCents: p.credit_cents,
  referralCode: p.referral_code ?? '',
  referredBy: undef(p.referred_by),
  referralRewarded: p.referral_rewarded,
  suspended: !!p.suspended,
  hiddenReviewIds: p.hidden_review_ids ?? [],
  usedPromos: p.used_promos ?? [],
});

/* -------------------------------- reads -------------------------------- */

export interface Snapshot {
  me: User;
  laundries: Laundry[];
  reviews: Review[];
  orders: Order[];
  notifications: AppNotification[];
  paymentConfig: PaymentConfig;
}

/** What checkout may offer. Falls back to test cards if the payments update is not installed yet. */
export async function loadPaymentConfig(): Promise<PaymentConfig> {
  const { data, error } = await db().rpc('payment_config');
  if (error || !data) return LEGACY_PAYMENT_CONFIG;
  const d = data as Row;
  return {
    stripe: !!d.stripe,
    cash: !!d.cash,
    demo: !!d.demo,
    cashMaxCents: Number(d.cashMaxCents ?? 0),
    methods: { ...LEGACY_PAYMENT_CONFIG.methods, ...(d.methods ?? {}) },
    mode: d.mode === 'live' ? 'live' : 'test',
  };
}

const must = <T,>(res: { data: T | null; error: unknown }) => {
  if (res.error) throw res.error;
  return res.data as T;
};

/** Everything the signed-in user needs, in one round of parallel requests. Row-level security limits each table to what they may see. */
export async function loadSnapshot(userId: string): Promise<Snapshot> {
  const s = db();
  // Unpaid online orders whose checkout expired are cancelled first (no-op before the payments update).
  await s.rpc('expire_my_unpaid_orders').then(() => undefined, () => undefined);
  const [profile, addresses, payments, laundries, reviews, orders, notifications, paymentConfig] = await Promise.all([
    s.from('profiles').select('*').eq('id', userId).maybeSingle(),
    s.from('addresses').select('*').eq('user_id', userId).order('created_at'),
    s.from('payment_methods').select('*').eq('user_id', userId).order('created_at'),
    s.from('laundries').select('*, services(*)'),
    s.from('reviews').select('*').order('created_at', { ascending: false }).limit(500),
    s.from('orders').select('*').order('created_at', { ascending: false }).limit(200),
    s.from('notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(100),
    loadPaymentConfig(),
  ]);
  const p = must<Row | null>(profile);
  if (!p) throw new Error('Your profile could not be found. Make sure supabase/setup.sql was run before you created this account.');
  return {
    me: toUser(p, must<Row[]>(addresses), must<Row[]>(payments)),
    laundries: must<Row[]>(laundries).map(toLaundry),
    reviews: must<Row[]>(reviews).map(toReview),
    orders: must<Row[]>(orders).map(toOrder),
    notifications: must<Row[]>(notifications).map(toNotification),
    paymentConfig,
  };
}

/* -------------------------------- auth -------------------------------- */

export async function cloudSignUp(i: { name: string; email: string; phone: string; password: string; role: 'customer' | 'partner'; referralCode?: string }) {
  const code = i.referralCode?.trim().toUpperCase();
  if (code) {
    const { data, error } = await db().rpc('referral_code_exists', { p_code: code });
    if (error) throw error;
    if (!data) return { error: 'REFERRAL' as const };
  }
  const { data, error } = await db().auth.signUp({
    email: i.email.trim().toLowerCase(),
    password: i.password,
    options: { data: { name: i.name.trim(), phone: i.phone, role: i.role, referral_code: code ?? null } },
  });
  if (error) throw error;
  if (!data.session || !data.user) return { error: 'CONFIRM' as const };
  return { userId: data.user.id };
}

export async function cloudSignIn(email: string, password: string) {
  const { data, error } = await db().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) throw error;
  return data.user.id;
}

export async function cloudSession() {
  const { data } = await db().auth.getSession();
  return data.session?.user.id ?? null;
}

export async function cloudSignOut() {
  await db().auth.signOut().catch(() => {});
}

export async function cloudChangePassword(email: string, current: string, next: string) {
  const check = await db().auth.signInWithPassword({ email, password: current });
  if (check.error) return 'Your current password is incorrect.';
  const { error } = await db().auth.updateUser({ password: next });
  return error ? friendlyError(error) : null;
}

export const onAuthSignedOut = (fn: () => void) => db().auth.onAuthStateChange((event) => event === 'SIGNED_OUT' && fn());

/* ------------------------------- writes ------------------------------- */

const run = async (p: PromiseLike<{ error: unknown }>) => {
  const { error } = await p;
  if (error) throw error;
};
const rpc = async <T = unknown,>(fn: string, args?: Row) => {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export const cloud = {
  updateProfile: (id: string, patch: Row) => run(db().from('profiles').update(patch).eq('id', id)),
  upsertAddress: (a: Address) =>
    run(db().from('addresses').upsert({ id: a.id, label: a.label, line1: a.line1, line2: a.line2 ?? null, city: a.city, state: a.state, zip: a.zip, instructions: a.instructions ?? null })),
  deleteAddress: (id: string) => run(db().from('addresses').delete().eq('id', id)),
  addPayment: (p: PaymentMethod) => run(db().from('payment_methods').insert({ id: p.id, brand: p.brand, last4: p.last4, exp: p.exp, holder: p.holder })),
  deletePayment: (id: string) => run(db().from('payment_methods').delete().eq('id', id)),
  reportReview: (id: string) => rpc('report_review', { p_review_id: id }),

  placeOrder: async (payload: Row) => toOrder(await rpc<Row>('place_order', { p: payload })),
  orderPayments: async (orderId: string) =>
    must<Row[]>(await db().from('payments').select('*').eq('order_id', orderId).order('created_at')).map(toPayment),
  cancelOrder: (id: string, reason: string) => rpc('cancel_order', { p_order_id: id, p_reason: reason }),
  reportIssue: (id: string, kind: string, details: string) => rpc('report_issue', { p_order_id: id, p_kind: kind, p_details: details }),
  rateOrder: (id: string, rating: number, text: string, tags: string[], tip: number) =>
    rpc('rate_order', { p_order_id: id, p_rating: rating, p_text: text, p_tags: tags, p_extra_tip: tip }),
  advanceDemoOrders: () => rpc<number>('advance_demo_orders'),

  registerLaundry: (payload: Row) => rpc<string>('register_laundry', { p: payload }),
  updateLaundry: (id: string, patch: Partial<Laundry>) => {
    const map: Record<string, string> = {
      name: 'name', tagline: 'tagline', about: 'about', neighborhood: 'neighborhood', address: 'address', city: 'city', state: 'state', zip: 'zip',
      phone: 'phone', priceLevel: 'price_level', turnaroundHrs: 'turnaround_hrs', expressAvailable: 'express_available', expressFeeCents: 'express_fee_cents',
      expressHrs: 'express_hrs', minOrderCents: 'min_order_cents', deliveryFeeCents: 'delivery_fee_cents', freeDeliveryOverCents: 'free_delivery_over_cents',
      serviceZips: 'service_zips', serviceRules: 'service_rules', sameDayLimit: 'same_day_limit', cutoffHour: 'cutoff_hour',
      tags: 'tags', eco: 'eco', acceptingOrders: 'accepting_orders', hours: 'hours', cover: 'cover',
    };
    const row: Row = {};
    for (const [k, v] of Object.entries(patch)) if (map[k]) row[map[k]] = v;
    return Object.keys(row).length ? run(db().from('laundries').update(row).eq('id', id)) : Promise.resolve();
  },
  upsertService: (laundryId: string, s: ServiceItem) =>
    run(
      db().from('services').upsert({
        id: s.id, laundry_id: laundryId, category: s.category, name: s.name, description: s.description ?? null,
        price_cents: s.priceCents, unit: s.unit, popular: !!s.popular, available: s.available,
      }),
    ),
  deleteService: (id: string) => run(db().from('services').delete().eq('id', id)),
  sameDayAvailable: (id: string, date: string) => rpc<boolean>('same_day_available', { p_laundry: id, p_date: date }),
  pilotStep: (id: string, action: string, data: Row) => rpc('pilot_step', { p_id: id, p_action: action, p_data: data }),
  setOrderStatus: (id: string, status: OrderStatus) => rpc('set_order_status', { p_order_id: id, p_status: status }),
  setOrderWeight: (id: string, weight: number) => rpc('set_order_weight', { p_order_id: id, p_weight: weight }),
  replyToReview: (id: string, text: string) => rpc('reply_to_review', { p_review_id: id, p_text: text }),

  markRead: (id: string) => run(db().from('notifications').update({ read: true }).eq('id', id)),
  markAllRead: (userId: string) => run(db().from('notifications').update({ read: true }).eq('user_id', userId).eq('read', false)),
  deleteAccount: () => rpc('delete_my_account'),
};

/* ------------------------------- realtime ------------------------------ */

let channel: RealtimeChannel | null = null;

/** Live updates: any change to the user's orders, notifications, reviews or laundries triggers `onChange`. */
export function subscribeRealtime(userId: string, onChange: () => void) {
  unsubscribeRealtime();
  const s = db();
  channel = s
    .channel(`crisply-${userId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'reviews' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'laundries' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, onChange)
    .subscribe();
}

export function unsubscribeRealtime() {
  if (channel && supabase) supabase.removeChannel(channel);
  channel = null;
}
