import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { create, StoreApi } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { Business, PROMOS } from '@/config/brand';
import { DRIVERS, defaultCarePrefs, defaultNotifPrefs, seedLaundries, seedNotifications, seedOrders, seedReviews, seedUsers } from '@/data/seed';
import { STATUS_FLOW, STATUS_META, isActive, money, orderNumber, uid } from '@/lib/format';
import { LEGACY_PAYMENT_CONFIG, cloud, cloudChangePassword, cloudSession, cloudSignIn, cloudSignOut, cloudSignUp, emitCloudError, friendlyError, loadSnapshot, onAuthSignedOut, subscribeRealtime, unsubscribeRealtime } from '@/lib/cloud';
import { needsSettlement, settlePayment } from '@/lib/payments';
import { computePricing } from '@/lib/pricing';
import { cloudEnabled } from '@/lib/supabase';
import type {
  Address,
  AppNotification,
  CarePreferences,
  Cart,
  Laundry,
  NotificationPrefs,
  Order,
  OrderLine,
  OrderStatus,
  PaymentConfig,
  PaymentMethod,
  PaymentMode,
  Review,
  ServiceItem,
  Slot,
  ThemePref,
  User,
} from '@/lib/types';

export async function hashPassword(email: string, password: string) {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `crisply::${email.trim().toLowerCase()}::${password}`);
}

/** How long each stage lasts for simulated (demo) orders, in ms. */
export const SIM_STAGE_MS: Partial<Record<OrderStatus, number>> = {
  placed: 10000,
  confirmed: 18000,
  driver_to_pickup: 26000,
  picked_up: 20000,
  processing: 36000,
  ready: 18000,
  out_for_delivery: 30000,
};

type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string };
const ok = <T,>(data: T): Result<T> => ({ ok: true, data });
const fail = (error: string): Result<never> => ({ ok: false, error });

export interface PlaceOrderInput {
  speed: 'standard' | 'express';
  pickup: Slot;
  delivery: Slot;
  addressId: string;
  /** 'stripe' pays online on the Stripe page, 'cash' at delivery, 'demo' with a saved test card. */
  paymentMode: PaymentMode;
  /** The test card, for paymentMode 'demo'. */
  paymentId?: string;
  carePrefs: CarePreferences;
  tipCents: number;
  promoCode?: string;
  useCredit: boolean;
}

export interface PartnerSignupInput {
  name: string;
  email: string;
  phone: string;
  password: string;
  laundry: Omit<Laundry, 'id' | 'ownerId' | 'rating' | 'reviewCount' | 'ordersCompleted' | 'createdAt' | 'distanceMi' | 'isNew' | 'featured' | 'acceptingOrders' | 'services'> & {
    services: Omit<ServiceItem, 'id'>[];
  };
}

interface State {
  _hydrated: boolean;
  /** Session restored (cloud) or not needed (offline). The app waits for this before routing. */
  _ready: boolean;
  bootstrap: () => Promise<void>;
  /** Re-download the signed-in user's data from Supabase. No-op offline. */
  sync: () => Promise<void>;
  hasOnboarded: boolean;
  themePref: ThemePref;
  currentUserId: string | null;
  users: User[];
  laundries: Laundry[];
  reviews: Review[];
  orders: Order[];
  notifications: AppNotification[];
  cart: Cart | null;
  /** Ways to pay that checkout may offer (set by the super admin in cloud mode). */
  paymentConfig: PaymentConfig;

  // session
  completeOnboarding: () => void;
  setThemePref: (p: ThemePref) => void;
  signUp: (i: { name: string; email: string; phone: string; password: string; referralCode?: string }) => Promise<Result<User>>;
  signIn: (email: string, password: string) => Promise<Result<User>>;
  signInDemo: (role: 'customer' | 'partner') => User | undefined;
  signOut: () => void;
  deleteAccount: () => Promise<Result>;
  updateProfile: (patch: Partial<Pick<User, 'name' | 'phone' | 'email'>>) => Result;
  changePassword: (current: string, next: string) => Promise<Result>;
  resetDemoData: () => void;

  // customer data
  saveAddress: (a: Omit<Address, 'id'> & { id?: string }, makeDefault?: boolean) => string;
  removeAddress: (id: string) => void;
  setDefaultAddress: (id: string) => void;
  addPayment: (p: Omit<PaymentMethod, 'id'>) => string;
  removePayment: (id: string) => void;
  setDefaultPayment: (id: string) => void;
  setCarePrefs: (p: CarePreferences) => void;
  setNotifPrefs: (p: NotificationPrefs) => void;
  toggleFavorite: (laundryId: string) => void;
  reportReview: (reviewId: string) => void;

  // cart
  setCartQty: (laundryId: string, itemId: string, qty: number) => void;
  clearCart: () => void;
  reorder: (orderId: string) => boolean;

  // orders
  placeOrder: (i: PlaceOrderInput) => Promise<Result<Order>>;
  cancelOrder: (orderId: string, reason: string) => void;
  reportIssue: (orderId: string, kind: string, details: string) => void;
  rateOrder: (orderId: string, rating: number, text: string, tags: string[], extraTipCents: number) => void;
  tick: () => void;

  // partner
  registerPartner: (i: PartnerSignupInput) => Promise<Result<User>>;
  updateLaundry: (laundryId: string, patch: Partial<Laundry>) => void;
  saveService: (laundryId: string, s: Omit<ServiceItem, 'id'> & { id?: string }) => void;
  removeService: (laundryId: string, serviceId: string) => void;
  partnerSetStatus: (orderId: string, status: OrderStatus) => void;
  setOrderWeight: (orderId: string, weightLb: number) => void;
  replyToReview: (reviewId: string, text: string) => void;

  // notifications
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
}

const fresh = () => {
  const now = Date.now();
  const laundries = seedLaundries(now);
  const users = seedUsers(now);
  return {
    users,
    laundries,
    reviews: seedReviews(laundries, now),
    orders: seedOrders(laundries, users, now).map((o) =>
      o.simulated ? { ...o, timeline: o.timeline.map((t, i, a) => (i === a.length - 1 ? { ...t, at: now } : t)) } : o,
    ),
    notifications: seedNotifications(now),
    cart: null as Cart | null,
  };
};

/** Offline demo: test cards and cash. Online payment needs the Supabase backend. */
export const OFFLINE_PAYMENT_CONFIG: PaymentConfig = {
  stripe: false,
  cash: true,
  demo: true,
  cashMaxCents: 25000,
  methods: { card: true, apple_pay: true, google_pay: true, cashapp: true, amazon_pay: true, link: true },
  mode: 'test',
};

const emptyData = () => ({ users: [] as User[], laundries: [] as Laundry[], reviews: [] as Review[], orders: [] as Order[], notifications: [] as AppNotification[], cart: null as Cart | null });

const note = (userId: string, kind: AppNotification['kind'], title: string, body: string, orderId?: string): AppNotification => ({
  id: uid('n'),
  userId,
  kind,
  title,
  body,
  at: Date.now(),
  read: false,
  orderId,
});

/** Credits the inviter once the invited customer's first order is delivered. */
function referralReward(users: User[], order: Order): { users: User[]; notes: AppNotification[] } {
  const customer = users.find((u) => u.id === order.customerId);
  if (!customer?.referredBy || customer.referralRewarded) return { users, notes: [] };
  const referrer = users.find((u) => u.referralCode === customer.referredBy);
  return {
    users: users.map((u) =>
      u.id === customer.id ? { ...u, referralRewarded: true } : referrer && u.id === referrer.id ? { ...u, creditCents: u.creditCents + Business.referralCreditCents } : u,
    ),
    notes: referrer
      ? [note(referrer.id, 'promo', 'You earned credit', `${customer.name.split(' ')[0]} completed a first order. ${money(Business.referralCreditCents)} was added to your account.`)]
      : [],
  };
}

const newUser = (i: { name: string; email: string; phone: string; passwordHash: string; role: User['role']; laundryId?: string }): User => ({
  id: uid('u'),
  name: i.name.trim(),
  email: i.email.trim().toLowerCase(),
  phone: i.phone,
  passwordHash: i.passwordHash,
  role: i.role,
  laundryId: i.laundryId,
  createdAt: Date.now(),
  addresses: [],
  payments: [],
  carePrefs: defaultCarePrefs,
  notifPrefs: defaultNotifPrefs,
  favorites: [],
  creditCents: 0,
  referralCode: `${i.name.trim().split(' ')[0].toUpperCase().replace(/[^A-Z]/g, '').slice(0, 8) || 'FRESH'}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
  hiddenReviewIds: [],
  usedPromos: [],
});

/** Re-price an order once the laundry has weighed the load. */
function applyWeight(order: Order, laundry: Laundry | undefined, weightLb: number): Order {
  const lbLines = order.lines.filter((l) => l.unit === 'lb');
  if (!lbLines.length || !laundry) return { ...order, estimated: false };
  const est = lbLines.reduce((s, l) => s + l.qty, 0) || 1;
  let remaining = weightLb;
  const lines: OrderLine[] = order.lines.map((l) => {
    if (l.unit !== 'lb') return l;
    const isLast = l === lbLines[lbLines.length - 1];
    const q = isLast ? Math.max(0, Math.round(remaining * 10) / 10) : Math.round(((l.qty / est) * weightLb) * 10) / 10;
    remaining -= q;
    return { ...l, qty: q };
  });
  const pricing = computePricing({
    laundry,
    lines,
    speed: order.speed,
    tipCents: order.pricing.tipCents,
    promoCode: order.promoCode,
    availableCreditCents: order.pricing.creditCents,
    state: order.address.state,
  });
  return { ...order, lines, pricing, estimated: false, actualWeightLb: weightLb };
}

const customerCopy: Partial<Record<OrderStatus, (o: Order) => [string, string]>> = {
  confirmed: (o) => ['Order confirmed', `${o.laundryName} confirmed order ${o.number}.`],
  driver_to_pickup: (o) => ['Your driver is on the way', `${o.driver.name} is heading to you in a ${o.driver.vehicle}.`],
  picked_up: (o) => ['Laundry picked up', `Order ${o.number} is on its way to ${o.laundryName}.`],
  processing: (o) => ['Weighed and in the wash', o.actualWeightLb ? `Your load weighed ${o.actualWeightLb} lb. Final total ${money(o.pricing.totalCents)}.` : `${o.laundryName} has started cleaning your order.`],
  ready: (o) => ['Fresh and ready', `Order ${o.number} is clean, packed and ready for delivery.`],
  out_for_delivery: (o) => ['Out for delivery', `${o.driver.name} is bringing your laundry back.`],
  delivered: (o) => ['Delivered', `Order ${o.number} was delivered. Tap to rate ${o.laundryName}.`],
  declined: (o) => ['Order declined', `${o.laundryName} could not take order ${o.number}. You were not charged.`],
};

/* --------------------------------------------------------------------------
 * Cloud mode (Supabase). Every action first updates the screen instantly using
 * the local logic above, then sends the change to Supabase. The server is the
 * source of truth: after each write the app re-downloads the user's data, and
 * if the server refused a change the user sees why and the screen corrects.
 * ------------------------------------------------------------------------ */

let writeQueue: Promise<unknown> = Promise.resolve();
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let advancing = false;

function withCloud(local: State, set: StoreApi<State>['setState'], get: StoreApi<State>['getState']): State {
  const myId = () => get().currentUserId;
  const me = () => get().users.find((u) => u.id === myId());

  const pull = async () => {
    const id = myId();
    if (!id) return;
    try {
      const snap = await loadSnapshot(id);
      if (myId() !== id) return; // signed out meanwhile
      set({ users: [snap.me], laundries: snap.laundries, reviews: snap.reviews, orders: snap.orders, notifications: snap.notifications, paymentConfig: snap.paymentConfig });
      autoSettle(snap.orders);
    } catch (e) {
      emitCloudError(friendlyError(e));
    }
  };
  /**
   * Keeps money in step with orders: once a price is final (weigh-in, or confirmation for itemised
   * orders) the server captures the hold, and a cancelled order's hold is released. The server does
   * the work and is idempotent; this only decides when to ask (at most once a minute per order).
   */
  const autoSettle = (orders: Order[]) => {
    for (const o of orders) {
      if (!needsSettlement(o)) continue;
      settlePayment(o.id)
        .then((r) => r && scheduleSync(800))
        .catch(() => undefined);
    }
  };
  /** After an action that can change what is owed, settle straight away (Stripe orders only). */
  const settleAfter = (orderId: string) => {
    const o = get().orders.find((x) => x.id === orderId);
    return o?.paymentMode === 'stripe' ? settlePayment(orderId, true).catch(() => undefined) : Promise.resolve();
  };
  const scheduleSync = (delay = 300) => {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      void pull();
    }, delay);
  };
  /** Writes run one at a time, in order, so a weigh-in always lands before the status change that needs it. */
  const remote = (fn: () => Promise<unknown>) => {
    writeQueue = writeQueue.then(fn).then(
      () => scheduleSync(),
      (e) => {
        emitCloudError(friendlyError(e));
        scheduleSync(0);
      },
    );
  };
  const settled = () => writeQueue.catch(() => {});

  /** keepCart: restoring the same user at app launch keeps their basket; a fresh sign-in starts empty. */
  const startSession = async (userId: string, keepCart = false) => {
    const snap = await loadSnapshot(userId);
    set({ currentUserId: userId, hasOnboarded: true, cart: keepCart && get().currentUserId === userId ? get().cart : null, users: [snap.me], laundries: snap.laundries, reviews: snap.reviews, orders: snap.orders, notifications: snap.notifications, paymentConfig: snap.paymentConfig });
    autoSettle(snap.orders);
    subscribeRealtime(userId, () => scheduleSync(400));
    return snap.me;
  };
  const clearSession = () => {
    unsubscribeRealtime();
    set({ currentUserId: null, ...emptyData(), laundries: get().laundries });
  };
  const profilePatch = (patch: Record<string, unknown>) => {
    const id = myId();
    if (id) remote(() => cloud.updateProfile(id, patch));
  };
  const CONFIRM_MSG = 'Your account was created, but this Supabase project still requires email confirmation. Open the link we emailed you, then sign in.';

  return {
    ...local,

    bootstrap: async () => {
      try {
        const id = await cloudSession();
        if (id) await startSession(id, true);
        else clearSession();
      } catch (e) {
        emitCloudError(friendlyError(e));
        clearSession();
      }
      onAuthSignedOut(() => clearSession());
      set({ _ready: true });
    },
    sync: pull,

    signUp: async (i) => {
      try {
        const res = await cloudSignUp({ ...i, role: 'customer' });
        if ('error' in res) return fail(res.error === 'REFERRAL' ? 'REFERRAL' : CONFIRM_MSG);
        return ok(await startSession(res.userId));
      } catch (e) {
        return fail(friendlyError(e));
      }
    },
    signIn: async (email, password) => {
      try {
        return ok(await startSession(await cloudSignIn(email, password)));
      } catch (e) {
        return fail(friendlyError(e));
      }
    },
    signInDemo: () => {
      emitCloudError('Demo accounts are only available in offline mode. Create an account instead.');
      return undefined;
    },
    signOut: () => {
      clearSession();
      void cloudSignOut();
    },
    deleteAccount: async () => {
      try {
        await settled();
        await cloud.deleteAccount();
        clearSession();
        await cloudSignOut();
        return ok(undefined);
      } catch (e) {
        return fail(friendlyError(e));
      }
    },
    updateProfile: (patch) => {
      const res = local.updateProfile(patch);
      const u = me();
      if (res.ok && u) profilePatch({ name: u.name, phone: u.phone });
      return res;
    },
    changePassword: async (current, next) => {
      const u = me();
      if (!u) return fail('Not signed in');
      const err = await cloudChangePassword(u.email, current, next);
      return err ? fail(err) : ok(undefined);
    },
    resetDemoData: () => void pull(),

    saveAddress: (a, makeDefault) => {
      const id = local.saveAddress(a, makeDefault);
      const u = me();
      const saved = u?.addresses.find((x) => x.id === id);
      if (saved) {
        remote(() => cloud.upsertAddress(saved));
        profilePatch({ default_address_id: u!.defaultAddressId ?? null });
      }
      return id;
    },
    removeAddress: (id) => {
      local.removeAddress(id);
      remote(() => cloud.deleteAddress(id));
      profilePatch({ default_address_id: me()?.defaultAddressId ?? null });
    },
    setDefaultAddress: (id) => {
      local.setDefaultAddress(id);
      profilePatch({ default_address_id: id });
    },
    addPayment: (p) => {
      const id = local.addPayment(p);
      const card = me()?.payments.find((x) => x.id === id);
      if (card) {
        remote(() => cloud.addPayment(card));
        profilePatch({ default_payment_id: me()?.defaultPaymentId ?? null });
      }
      return id;
    },
    removePayment: (id) => {
      local.removePayment(id);
      remote(() => cloud.deletePayment(id));
      profilePatch({ default_payment_id: me()?.defaultPaymentId ?? null });
    },
    setDefaultPayment: (id) => {
      local.setDefaultPayment(id);
      profilePatch({ default_payment_id: id });
    },
    setCarePrefs: (p) => {
      local.setCarePrefs(p);
      profilePatch({ care_prefs: p });
    },
    setNotifPrefs: (p) => {
      local.setNotifPrefs(p);
      profilePatch({ notif_prefs: p });
    },
    toggleFavorite: (laundryId) => {
      local.toggleFavorite(laundryId);
      profilePatch({ favorites: me()?.favorites ?? [] });
    },
    reportReview: (reviewId) => {
      local.reportReview(reviewId);
      remote(() => cloud.reportReview(reviewId));
    },

    placeOrder: async (i) => {
      const cart = get().cart;
      if (!cart || !me()) return fail('Your basket is empty.');
      try {
        await settled(); // make sure a just-added address or card has reached the server
        const order = await cloud.placeOrder({
          laundryId: cart.laundryId,
          lines: cart.lines.map((l) => ({ itemId: l.itemId, qty: l.qty })),
          speed: i.speed,
          pickup: i.pickup,
          delivery: i.delivery,
          addressId: i.addressId,
          paymentMode: i.paymentMode,
          paymentId: i.paymentMode === 'demo' ? (i.paymentId ?? null) : null,
          carePrefs: i.carePrefs,
          tipCents: i.tipCents,
          promoCode: i.promoCode ?? null,
          useCredit: i.useCredit,
        });
        set((s) => ({ orders: [order, ...s.orders.filter((o) => o.id !== order.id)], cart: null }));
        scheduleSync(0);
        return ok(order);
      } catch (e) {
        return fail(friendlyError(e));
      }
    },
    cancelOrder: (orderId, reason) => {
      local.cancelOrder(orderId, reason);
      remote(async () => {
        await cloud.cancelOrder(orderId, reason);
        await settleAfter(orderId); // releases the payment hold
      });
    },
    reportIssue: (orderId, kind, details) => {
      local.reportIssue(orderId, kind, details);
      remote(() => cloud.reportIssue(orderId, kind, details));
    },
    rateOrder: (orderId, rating, text, tags, extraTipCents) => {
      local.rateOrder(orderId, rating, text, tags, extraTipCents);
      remote(async () => {
        await cloud.rateOrder(orderId, rating, text, tags, extraTipCents);
        if (extraTipCents > 0) await settleAfter(orderId); // charges the extra tip
      });
    },
    tick: () => {
      // Demo laundries (no owner) are advanced by the server; real laundries advance their own orders.
      const id = myId();
      if (advancing || !id) return;
      if (!get().orders.some((o) => o.customerId === id && o.simulated && isActive(o.status))) return;
      advancing = true;
      cloud
        .advanceDemoOrders()
        .then((n) => n > 0 && scheduleSync(0))
        .catch(() => {})
        .finally(() => (advancing = false));
    },

    registerPartner: async (i) => {
      try {
        const res = await cloudSignUp({ name: i.name, email: i.email, phone: i.phone, password: i.password, role: 'partner' });
        if ('error' in res) return fail(CONFIRM_MSG);
        await cloud.registerLaundry(i.laundry as unknown as Record<string, unknown>);
        return ok(await startSession(res.userId));
      } catch (e) {
        return fail(friendlyError(e));
      }
    },
    updateLaundry: (laundryId, patch) => {
      local.updateLaundry(laundryId, patch);
      remote(() => cloud.updateLaundry(laundryId, patch));
    },
    saveService: (laundryId, sv) => {
      const id = sv.id ?? uid(`${laundryId}_s`);
      local.saveService(laundryId, { ...sv, id });
      const saved = get().laundries.find((l) => l.id === laundryId)?.services.find((x) => x.id === id);
      if (saved) remote(() => cloud.upsertService(laundryId, saved));
    },
    removeService: (laundryId, serviceId) => {
      local.removeService(laundryId, serviceId);
      remote(() => cloud.deleteService(serviceId));
    },
    partnerSetStatus: (orderId, status) => {
      local.partnerSetStatus(orderId, status);
      remote(async () => {
        await cloud.setOrderStatus(orderId, status);
        await settleAfter(orderId); // confirmation charges itemised orders; declining releases the hold
      });
    },
    setOrderWeight: (orderId, weightLb) => {
      local.setOrderWeight(orderId, weightLb);
      remote(async () => {
        await cloud.setOrderWeight(orderId, weightLb);
        await settleAfter(orderId); // charges the final weighed amount
      });
    },
    replyToReview: (reviewId, text) => {
      local.replyToReview(reviewId, text);
      remote(() => cloud.replyToReview(reviewId, text));
    },
    markNotificationRead: (id) => {
      local.markNotificationRead(id);
      remote(() => cloud.markRead(id));
    },
    markAllNotificationsRead: () => {
      local.markAllNotificationsRead();
      const id = myId();
      if (id) remote(() => cloud.markAllRead(id));
    },
  };
}

export const useApp = create<State>()(
  persist(
    (set, get) => {
      const me = () => get().users.find((u) => u.id === get().currentUserId);
      const patchMe = (fn: (u: User) => User) => set((s) => ({ users: s.users.map((u) => (u.id === s.currentUserId ? fn(u) : u)) }));

      const moveOrder = (order: Order, status: OrderStatus, s: Pick<State, 'laundries'>): { order: Order; notes: AppNotification[] } => {
        let next: Order = { ...order, status, timeline: [...order.timeline, { status, at: Date.now() }] };
        if (next.estimated && STATUS_FLOW.indexOf(status) >= STATUS_FLOW.indexOf('processing')) {
          const est = next.lines.filter((l) => l.unit === 'lb').reduce((a, l) => a + l.qty, 0);
          if (est > 0) {
            // Demo scale: within about ±8% of the customer's estimate, deterministic per order.
            const seed = order.number.charCodeAt(order.number.length - 1) % 9;
            const weight = Math.max(1, Math.round(est * (0.94 + seed * 0.015) * 10) / 10);
            next = applyWeight(next, s.laundries.find((l) => l.id === order.laundryId), weight);
          }
        }
        if (status === 'delivered' && next.paymentMode === 'cash') next = { ...next, paymentStatus: 'cash_collected', amountPaidCents: next.pricing.totalCents, balanceDueCents: 0 };
        const copy = customerCopy[status]?.(next);
        return { order: next, notes: copy ? [note(order.customerId, 'order', copy[0], copy[1], order.id)] : [] };
      };

      const local: State = {
        _hydrated: false,
        _ready: false,
        hasOnboarded: false,
        themePref: 'light',
        currentUserId: null,
        paymentConfig: cloudEnabled ? LEGACY_PAYMENT_CONFIG : OFFLINE_PAYMENT_CONFIG,
        ...(cloudEnabled ? emptyData() : fresh()),

        bootstrap: async () => {
          set({ _ready: true });
        },
        sync: async () => {},

        completeOnboarding: () => set({ hasOnboarded: true }),
        setThemePref: (themePref) => set({ themePref }),

        signUp: async ({ name, email, phone, password, referralCode }) => {
          const e = email.trim().toLowerCase();
          if (get().users.some((u) => u.email === e)) return fail('An account with this email already exists. Try signing in.');
          const code = referralCode?.trim().toUpperCase();
          const referrer = code ? get().users.find((u) => u.referralCode === code) : undefined;
          if (code && !referrer) return fail('REFERRAL');
          const user: User = { ...newUser({ name, email: e, phone, passwordHash: await hashPassword(e, password), role: 'customer' }), ...(referrer ? { referredBy: referrer.referralCode, creditCents: Business.referralCreditCents } : {}) };
          set((s) => ({
            users: [...s.users, user],
            currentUserId: user.id,
            hasOnboarded: true,
            cart: null,
            notifications: [
              note(user.id, 'promo', 'Welcome to Crisply', referrer ? `You have ${money(Business.referralCreditCents)} in credit from your invite. It applies at checkout.` : 'Use code FRESH20 for 20% off your first order.'),
              ...s.notifications,
            ],
          }));
          return ok(user);
        },

        signIn: async (email, password) => {
          const e = email.trim().toLowerCase();
          const user = get().users.find((u) => u.email === e);
          if (!user || user.passwordHash !== (await hashPassword(e, password))) return fail('That email and password do not match. Please try again.');
          set({ currentUserId: user.id, hasOnboarded: true, cart: null });
          return ok(user);
        },

        signInDemo: (role) => {
          const user = get().users.find((u) => u.id === (role === 'customer' ? 'u_demo' : 'u_partner'));
          if (!user) {
            // Demo accounts were deleted on this device: restore the sample data.
            set({ ...fresh() });
            return get().signInDemo(role);
          }
          const now = Date.now();
          set((s) => ({
            currentUserId: user.id,
            hasOnboarded: true,
            cart: null,
            // Restart the clock on live demo orders so the walkthrough begins when the demo is opened.
            orders: s.orders.map((o) =>
              o.simulated && o.customerId === user.id && isActive(o.status) ? { ...o, timeline: o.timeline.map((t, i, a) => (i === a.length - 1 ? { ...t, at: now } : t)) } : o,
            ),
          }));
          return user;
        },

        signOut: () => set({ currentUserId: null, cart: null }),

        deleteAccount: async () => {
          const u = me();
          if (!u) return fail('Not signed in');
          set((s) => {
            const now = Date.now();
            const notes: AppNotification[] = [];
            const refunds: Record<string, number> = {};
            const orders = s.orders.map((o) => {
              // A deleted customer's orders stay only as anonymised business records for the laundry.
              if (o.customerId === u.id)
                return { ...o, customerName: 'Deleted user', customerPhone: '', address: { ...o.address, line1: 'Removed', line2: undefined, instructions: undefined }, carePrefs: { ...o.carePrefs, notes: '' } };
              // A deleted laundry's open orders are declined so customers are told and never charged.
              if (u.role === 'partner' && o.laundryId === u.laundryId && isActive(o.status)) {
                notes.push(note(o.customerId, 'order', 'Order declined', `${o.laundryName} is no longer on Crisply, so order ${o.number} was cancelled. You were not charged.`, o.id));
                refunds[o.customerId] = (refunds[o.customerId] ?? 0) + o.pricing.creditCents;
                return { ...o, status: 'declined' as OrderStatus, simulated: false, timeline: [...o.timeline, { status: 'declined' as OrderStatus, at: now }] };
              }
              return o;
            });
            return {
              currentUserId: null,
              cart: null,
              orders,
              users: s.users.filter((x) => x.id !== u.id).map((x) => (refunds[x.id] ? { ...x, creditCents: x.creditCents + refunds[x.id] } : x)),
              reviews: s.reviews.filter((r) => r.userId !== u.id && !(u.role === 'partner' && r.laundryId === u.laundryId)),
              notifications: [...notes, ...s.notifications.filter((n) => n.userId !== u.id)],
              laundries: u.role === 'partner' ? s.laundries.filter((l) => l.id !== u.laundryId) : s.laundries,
            };
          });
          return ok(undefined);
        },

        updateProfile: (patch) => {
          const u = me();
          if (!u) return fail('Not signed in');
          if (patch.email) {
            const e = patch.email.trim().toLowerCase();
            if (e !== u.email) return fail('To change your email, contact support so we can verify it is you.');
          }
          patchMe((x) => ({ ...x, name: patch.name?.trim() || x.name, phone: patch.phone ?? x.phone }));
          return ok(undefined);
        },

        changePassword: async (current, next) => {
          const u = me();
          if (!u) return fail('Not signed in');
          if (u.passwordHash !== (await hashPassword(u.email, current))) return fail('Your current password is incorrect.');
          const passwordHash = await hashPassword(u.email, next);
          patchMe((x) => ({ ...x, passwordHash }));
          return ok(undefined);
        },

        resetDemoData: () => set({ ...fresh(), currentUserId: null }),

        saveAddress: (a, makeDefault) => {
          const id = a.id ?? uid('a');
          patchMe((u) => {
            const exists = u.addresses.some((x) => x.id === id);
            const addresses = exists ? u.addresses.map((x) => (x.id === id ? { ...a, id } : x)) : [...u.addresses, { ...a, id }];
            return { ...u, addresses, defaultAddressId: makeDefault || !u.defaultAddressId ? id : u.defaultAddressId };
          });
          return id;
        },
        removeAddress: (id) =>
          patchMe((u) => {
            const addresses = u.addresses.filter((x) => x.id !== id);
            return { ...u, addresses, defaultAddressId: u.defaultAddressId === id ? addresses[0]?.id : u.defaultAddressId };
          }),
        setDefaultAddress: (id) => patchMe((u) => ({ ...u, defaultAddressId: id })),

        addPayment: (p) => {
          const id = uid('p');
          patchMe((u) => ({ ...u, payments: [...u.payments, { ...p, id }], defaultPaymentId: u.defaultPaymentId ?? id }));
          return id;
        },
        removePayment: (id) =>
          patchMe((u) => {
            const payments = u.payments.filter((x) => x.id !== id);
            return { ...u, payments, defaultPaymentId: u.defaultPaymentId === id ? payments[0]?.id : u.defaultPaymentId };
          }),
        setDefaultPayment: (id) => patchMe((u) => ({ ...u, defaultPaymentId: id })),
        setCarePrefs: (carePrefs) => patchMe((u) => ({ ...u, carePrefs })),
        setNotifPrefs: (notifPrefs) => patchMe((u) => ({ ...u, notifPrefs })),
        toggleFavorite: (laundryId) =>
          patchMe((u) => ({ ...u, favorites: u.favorites.includes(laundryId) ? u.favorites.filter((f) => f !== laundryId) : [...u.favorites, laundryId] })),
        reportReview: (reviewId) => patchMe((u) => ({ ...u, hiddenReviewIds: [...new Set([...u.hiddenReviewIds, reviewId])] })),

        setCartQty: (laundryId, itemId, qty) =>
          set((s) => {
            const base: Cart = s.cart && s.cart.laundryId === laundryId ? s.cart : { laundryId, lines: [] };
            const others = base.lines.filter((l) => l.itemId !== itemId);
            const lines = qty > 0 ? [...others, { itemId, qty }] : others;
            return { cart: lines.length ? { laundryId, lines } : null };
          }),
        clearCart: () => set({ cart: null }),

        reorder: (orderId) => {
          const s = get();
          const order = s.orders.find((o) => o.id === orderId);
          const laundry = s.laundries.find((l) => l.id === order?.laundryId);
          if (!order || !laundry) return false;
          const lines = order.lines
            .filter((l) => laundry.services.some((x) => x.id === l.itemId && x.available))
            .map((l) => ({ itemId: l.itemId, qty: l.unit === 'lb' ? Math.max(1, Math.round(l.qty)) : l.qty }));
          if (!lines.length) return false;
          set({ cart: { laundryId: laundry.id, lines } });
          return true;
        },

        placeOrder: async (i) => {
          const s = get();
          const u = me();
          const cart = s.cart;
          if (!u || !cart) return fail('Your basket is empty.');
          const laundry = s.laundries.find((l) => l.id === cart.laundryId);
          const address = u.addresses.find((a) => a.id === i.addressId);
          const payment = i.paymentMode === 'demo' ? u.payments.find((p) => p.id === i.paymentId) : undefined;
          if (!laundry) return fail('This laundry is no longer available.');
          if (!laundry.acceptingOrders) return fail(`${laundry.name} is not accepting new orders right now.`);
          if (!address) return fail('Please add a pickup address.');
          if (i.paymentMode === 'stripe') return fail('Online payment needs the app to be connected to Supabase.');
          if (i.paymentMode === 'cash' && !s.paymentConfig.cash) return fail('Cash payment is not available right now.');
          if (i.paymentMode === 'demo' && !payment) return fail('Please add a payment method.');
          const lines: OrderLine[] = cart.lines.flatMap((l) => {
            const svc = laundry.services.find((x) => x.id === l.itemId && x.available);
            return svc ? [{ itemId: svc.id, name: svc.name, category: svc.category, unit: svc.unit, priceCents: svc.priceCents, qty: l.qty }] : [];
          });
          if (!lines.length) return fail('Your basket is empty.');
          const promo = i.promoCode ? PROMOS[i.promoCode] : undefined;
          const pricing = computePricing({
            laundry,
            lines,
            speed: i.speed,
            tipCents: i.tipCents,
            promoCode: promo?.code,
            availableCreditCents: i.useCredit ? u.creditCents : 0,
            state: address.state,
          });
          if (pricing.subtotalCents < laundry.minOrderCents) return fail(`${laundry.name} has a ${money(laundry.minOrderCents)} minimum order.`);
          if (i.paymentMode === 'cash' && pricing.totalCents > s.paymentConfig.cashMaxCents)
            return fail(`Cash is available for orders up to ${money(s.paymentConfig.cashMaxCents)}. Please choose another way to pay.`);
          const owner = laundry.ownerId ? s.users.find((x) => x.id === laundry.ownerId) : undefined;
          const now = Date.now();
          const order: Order = {
            id: uid('o'),
            number: orderNumber(),
            customerId: u.id,
            customerName: u.name,
            customerPhone: u.phone,
            laundryId: laundry.id,
            laundryName: laundry.name,
            lines,
            speed: i.speed,
            pickup: i.pickup,
            delivery: i.delivery,
            address,
            carePrefs: i.carePrefs,
            pricing,
            estimated: lines.some((l) => l.unit === 'lb'),
            promoCode: promo?.code,
            paymentLabel: payment ? `${payment.brand[0].toUpperCase()}${payment.brand.slice(1)} •••• ${payment.last4}` : 'Cash on delivery',
            paymentMode: i.paymentMode,
            paymentStatus: i.paymentMode === 'cash' ? 'cash_due' : 'none',
            balanceDueCents: i.paymentMode === 'cash' ? pricing.totalCents : 0,
            status: 'placed',
            timeline: [{ status: 'placed', at: now }],
            createdAt: now,
            driver: DRIVERS[Math.floor(Math.random() * DRIVERS.length)],
            simulated: !owner,
          };
          const notes = [note(u.id, 'order', 'Order placed', `We sent order ${order.number} to ${laundry.name}.`, order.id)];
          if (owner) notes.push(note(owner.id, 'partner', i.speed === 'express' ? 'Express order request' : 'New order request', `${u.name} requested a pickup. Tap to review.`, order.id));
          set((st) => ({
            orders: [order, ...st.orders],
            cart: null,
            notifications: [...notes, ...st.notifications],
            users: st.users.map((x) =>
              x.id === u.id ? { ...x, creditCents: x.creditCents - pricing.creditCents, usedPromos: promo ? [...x.usedPromos, promo.code] : x.usedPromos } : x,
            ),
          }));
          return ok(order);
        },

        cancelOrder: (orderId, reason) =>
          set((s) => {
            const order = s.orders.find((o) => o.id === orderId);
            if (!order || !isActive(order.status)) return s;
            const laundry = s.laundries.find((l) => l.id === order.laundryId);
            const notes = [note(order.customerId, 'order', 'Order cancelled', `Order ${order.number} was cancelled. Any authorisation hold will be released.`, order.id)];
            if (laundry?.ownerId) notes.push(note(laundry.ownerId, 'partner', 'Order cancelled', `${order.customerName} cancelled order ${order.number}.`, order.id));
            return {
              orders: s.orders.map((o) => (o.id === orderId ? { ...o, status: 'cancelled', cancelReason: reason, timeline: [...o.timeline, { status: 'cancelled', at: Date.now() }] } : o)),
              users: s.users.map((x) => (x.id === order.customerId ? { ...x, creditCents: x.creditCents + order.pricing.creditCents } : x)),
              notifications: [...notes, ...s.notifications],
            };
          }),

        reportIssue: (orderId, kind, details) =>
          set((s) => {
            const order = s.orders.find((o) => o.id === orderId);
            if (!order) return s;
            const laundry = s.laundries.find((l) => l.id === order.laundryId);
            const notes = [note(order.customerId, 'system', 'We received your report', `Our care team will reply about order ${order.number} within one business day.`, order.id)];
            if (laundry?.ownerId) notes.push(note(laundry.ownerId, 'partner', 'Issue reported', `${order.customerName} reported "${kind}" on order ${order.number}.`, order.id));
            return {
              orders: s.orders.map((o) => (o.id === orderId ? { ...o, issue: { kind, details, at: Date.now() } } : o)),
              notifications: [...notes, ...s.notifications],
            };
          }),

        rateOrder: (orderId, rating, text, tags, extraTipCents) =>
          set((s) => {
            const order = s.orders.find((o) => o.id === orderId);
            const u = s.users.find((x) => x.id === s.currentUserId);
            if (!order || !u || order.rated) return s;
            const parts = u.name.split(' ');
            const review: Review = {
              id: uid('r'),
              laundryId: order.laundryId,
              orderId,
              userId: u.id,
              author: `${parts[0]}${parts[1] ? ` ${parts[1][0]}.` : ''}`,
              rating,
              text: text.trim(),
              tags,
              at: Date.now(),
            };
            const laundry = s.laundries.find((l) => l.id === order.laundryId);
            return {
              reviews: [review, ...s.reviews],
              orders: s.orders.map((o) =>
                o.id === orderId
                  ? { ...o, rated: true, pricing: { ...o.pricing, tipCents: o.pricing.tipCents + extraTipCents, totalCents: o.pricing.totalCents + extraTipCents } }
                  : o,
              ),
              laundries: s.laundries.map((l) =>
                l.id === order.laundryId
                  ? { ...l, rating: Math.round(((l.rating * l.reviewCount + rating) / (l.reviewCount + 1)) * 100) / 100, reviewCount: l.reviewCount + 1 }
                  : l,
              ),
              notifications: laundry?.ownerId
                ? [note(laundry.ownerId, 'partner', `New ${rating}-star review`, `${review.author} reviewed order ${order.number}.`, order.id), ...s.notifications]
                : s.notifications,
            };
          }),

        tick: () => {
          const s = get();
          const now = Date.now();
          const due = s.orders.filter((o) => {
            if (!o.simulated || !isActive(o.status)) return false;
            const wait = SIM_STAGE_MS[o.status];
            const last = o.timeline[o.timeline.length - 1]?.at ?? o.createdAt;
            return wait !== undefined && now - last >= wait;
          });
          if (!due.length) return;
          const notes: AppNotification[] = [];
          let users = s.users;
          const orders = s.orders.map((o) => {
            if (!due.includes(o)) return o;
            const next = STATUS_FLOW[STATUS_FLOW.indexOf(o.status) + 1];
            if (!next) return o;
            const moved = moveOrder(o, next, s);
            notes.push(...moved.notes);
            if (next === 'delivered') {
              const reward = referralReward(users, moved.order);
              users = reward.users;
              notes.push(...reward.notes);
            }
            return moved.order;
          });
          set({ orders, users, notifications: [...notes, ...s.notifications] });
        },

        registerPartner: async (i) => {
          const e = i.email.trim().toLowerCase();
          if (get().users.some((u) => u.email === e)) return fail('An account with this email already exists. Try signing in.');
          const laundryId = uid('l');
          const user = newUser({ name: i.name, email: e, phone: i.phone, passwordHash: await hashPassword(e, i.password), role: 'partner', laundryId });
          const laundry: Laundry = {
            ...i.laundry,
            id: laundryId,
            ownerId: user.id,
            services: i.laundry.services.map((sv, n) => ({ ...sv, id: `${laundryId}_s${n}` })),
            rating: 0,
            reviewCount: 0,
            ordersCompleted: 0,
            distanceMi: Math.round((0.4 + Math.random() * 2.4) * 10) / 10,
            isNew: true,
            acceptingOrders: true,
            createdAt: Date.now(),
          };
          set((s) => ({
            users: [...s.users, user],
            laundries: [laundry, ...s.laundries],
            currentUserId: user.id,
            hasOnboarded: true,
            cart: null,
            notifications: [note(user.id, 'system', 'Your laundry is live', `${laundry.name} is now visible to customers nearby.`), ...s.notifications],
          }));
          return ok(user);
        },

        updateLaundry: (laundryId, patch) => set((s) => ({ laundries: s.laundries.map((l) => (l.id === laundryId ? { ...l, ...patch } : l)) })),

        saveService: (laundryId, sv) =>
          set((s) => ({
            laundries: s.laundries.map((l) => {
              if (l.id !== laundryId) return l;
              if (sv.id && l.services.some((x) => x.id === sv.id)) return { ...l, services: l.services.map((x) => (x.id === sv.id ? { ...x, ...sv, id: x.id } : x)) };
              return { ...l, services: [...l.services, { ...sv, id: sv.id ?? uid(`${laundryId}_s`) }] };
            }),
          })),
        removeService: (laundryId, serviceId) =>
          set((s) => ({ laundries: s.laundries.map((l) => (l.id === laundryId ? { ...l, services: l.services.filter((x) => x.id !== serviceId) } : l)) })),

        partnerSetStatus: (orderId, status) =>
          set((s) => {
            const order = s.orders.find((o) => o.id === orderId);
            if (!order || !isActive(order.status)) return s;
            const moved = moveOrder(order, status, s);
            const refund = status === 'declined' ? order.pricing.creditCents : 0;
            const reward = status === 'delivered' ? referralReward(s.users, moved.order) : { users: s.users, notes: [] };
            return {
              orders: s.orders.map((o) => (o.id === orderId ? moved.order : o)),
              notifications: [...moved.notes, ...reward.notes, ...s.notifications],
              users: refund ? reward.users.map((x) => (x.id === order.customerId ? { ...x, creditCents: x.creditCents + refund } : x)) : reward.users,
              laundries: status === 'delivered' ? s.laundries.map((l) => (l.id === order.laundryId ? { ...l, ordersCompleted: l.ordersCompleted + 1 } : l)) : s.laundries,
            };
          }),

        setOrderWeight: (orderId, weightLb) =>
          set((s) => {
            const order = s.orders.find((o) => o.id === orderId);
            if (!order) return s;
            const next = applyWeight(order, s.laundries.find((l) => l.id === order.laundryId), weightLb);
            return {
              orders: s.orders.map((o) => (o.id === orderId ? next : o)),
              notifications: [
                note(order.customerId, 'order', 'Your laundry was weighed', `${weightLb} lb. Your final total is ${money(next.pricing.totalCents)}.`, order.id),
                ...s.notifications,
              ],
            };
          }),

        replyToReview: (reviewId, text) =>
          set((s) => ({ reviews: s.reviews.map((r) => (r.id === reviewId ? { ...r, reply: { text: text.trim(), at: Date.now() } } : r)) })),

        markNotificationRead: (id) => set((s) => ({ notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) })),
        markAllNotificationsRead: () =>
          set((s) => ({ notifications: s.notifications.map((n) => (n.userId === s.currentUserId ? { ...n, read: true } : n)) })),
      };
      return cloudEnabled ? withCloud(local, set, get) : local;
    },
    {
      // Separate storage for cloud mode so offline demo data never mixes with real accounts.
      name: cloudEnabled ? 'crisply-cloud-v1' : 'crisply-store-v1',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ _hydrated, _ready, ...rest }) => rest,
      onRehydrateStorage: () => () => {
        useApp.setState({ _hydrated: true });
      },
    },
  ),
);

/* ------------------------------ selectors ------------------------------ */

export const useCurrentUser = () => useApp((s) => s.users.find((u) => u.id === s.currentUserId));
export const useLaundry = (id?: string) => useApp((s) => (id ? s.laundries.find((l) => l.id === id) : undefined));
export const useOrder = (id?: string) => useApp((s) => (id ? s.orders.find((o) => o.id === id) : undefined));
export const useUnreadCount = () => useApp((s) => s.notifications.filter((n) => n.userId === s.currentUserId && !n.read).length);
export const useCartCount = () => useApp((s) => s.cart?.lines.length ?? 0);

/** Next partner action for an order, used on the partner pipeline. */
export const PARTNER_NEXT: Partial<Record<OrderStatus, { status: OrderStatus; label: string }>> = {
  placed: { status: 'confirmed', label: 'Accept order' },
  confirmed: { status: 'driver_to_pickup', label: 'Send driver for pickup' },
  driver_to_pickup: { status: 'picked_up', label: 'Mark picked up' },
  picked_up: { status: 'processing', label: 'Start cleaning' },
  processing: { status: 'ready', label: 'Mark ready' },
  ready: { status: 'out_for_delivery', label: 'Send out for delivery' },
  out_for_delivery: { status: 'delivered', label: 'Mark delivered' },
};

export { STATUS_META, Business };
