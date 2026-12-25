/**
 * Super admin data layer. Every call is checked again on the server (supabase/admin.sql):
 * the database refuses these actions for anyone who is not in app_admins.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { friendlyError, toLaundry, toOrder, toPayment, toReview } from './cloud';
import { supabase } from './supabase';
import type { Laundry, OnlineMethod, Order, OrderPayment, PaymentStatus, Review, Role } from './types';

type Row = Record<string, any>;

const db = () => {
  if (!supabase) throw new Error('The admin dashboard needs the Supabase database. Add your keys to .env.');
  return supabase;
};
const must = <T,>(res: { data: T | null; error: unknown }) => {
  if (res.error) throw res.error;
  return res.data as T;
};
const rpc = async <T = unknown,>(fn: string, args?: Row) => must<T>(await db().rpc(fn, args));

/* --------------------------------- types --------------------------------- */

/** Admin > Payments. Secrets never come back from the server, only a hint like "sk_test_…AbCd". */
export interface AdminPaymentSettings {
  stripeEnabled: boolean;
  cashEnabled: boolean;
  demoEnabled: boolean;
  cashMaxCents: number;
  methods: Record<OnlineMethod, boolean>;
  siteUrl: string;
  mode: 'test' | 'live';
  connected: boolean;
  secretKeyHint: string;
  accountId: string;
  accountName: string;
  accountCountry: string;
  chargesEnabled: boolean;
  methodsSynced: boolean;
  webhookUrl: string;
  webhookReady: boolean;
  connectedAt: number | null;
  lastWebhookAt: number | null;
  stats: {
    heldCents: number;
    collected30dCents: number;
    refunded30dCents: number;
    cash30dCents: number;
    cashDueCents: number;
    awaitingPayment: number;
    balanceDue: number;
    failed: number;
    disputes: number;
  };
}

export interface AdminPaymentRow {
  id: string;
  orderId: string;
  number: string;
  customerName: string;
  laundryName: string;
  kind: 'checkout' | 'balance' | 'cash';
  provider: 'stripe' | 'cash';
  status: string;
  amountCents: number;
  capturableCents: number;
  capturedCents: number;
  refundedCents: number;
  methodType?: string;
  methodLabel?: string;
  livemode: boolean;
  receiptUrl?: string;
  paymentIntentId?: string;
  failureMessage?: string;
  orderPaymentStatus: PaymentStatus;
  orderStatus: string;
  createdAt: number;
}

export interface AdminStats {
  customers: number;
  partners: number;
  suspendedUsers: number;
  newUsers7d: number;
  laundries: number;
  laundriesLive: number;
  laundriesUnverified: number;
  laundriesSuspended: number;
  ordersTotal: number;
  ordersToday: number;
  ordersActive: number;
  ordersDelivered: number;
  ordersCancelled: number;
  gmvCents: number;
  revenueCents: number;
  partnerPayoutCents: number;
  tipsCents: number;
  avgOrderCents: number;
  openIssues: number;
  openReports: number;
  avgRating: number;
  byStatus: Record<string, number>;
  daily: { date: string; orders: number; gmvCents: number }[];
  topLaundries: { id: string; name: string; rating: number; orders: number; gmvCents: number }[];
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: Role;
  suspended: boolean;
  creditCents: number;
  laundryId?: string;
  referralCode?: string;
  createdAt: number;
  orders: number;
  spentCents: number;
  lastOrderAt?: number;
}

export interface ReportedReview {
  review: Review;
  reports: number;
  firstReportedAt: number;
}

export interface Promo {
  code: string;
  label: string;
  kind: 'percent' | 'flat' | 'free_delivery';
  /** percent: 0–1. flat: cents. */
  value: number;
  maxCents?: number;
  firstOrderOnly: boolean;
  active: boolean;
}

/* --------------------------------- reads --------------------------------- */

export interface RouteCost {
  pickup_cents: number;
  return_cents: number;
  recorded_at: string;
}

export const admin = {
  routeCosts: async (id: string) => must<RouteCost[]>(await db().from('route_costs')
    .select('pickup_cents,return_cents,recorded_at').eq('order_id', id).order('id', { ascending: false }).limit(5)),
  saveCosts: async (order_id: string, pickup_cents: number, return_cents: number) =>
    must(await db().from('route_costs').insert({ order_id, pickup_cents, return_cents })),
  stats: async (): Promise<AdminStats> => {
    const s = await rpc<Row>('admin_stats');
    return { ...(s as AdminStats), avgRating: Number(s.avgRating), daily: s.daily ?? [], topLaundries: s.topLaundries ?? [] };
  },

  users: async (): Promise<AdminUser[]> =>
    ((await rpc<Row[]>('admin_users')) ?? []).map((u) => ({
      ...u,
      laundryId: u.laundryId ?? undefined,
      createdAt: Date.parse(u.created_at),
      lastOrderAt: u.lastOrderAt ? Date.parse(u.lastOrderAt) : undefined,
      orders: Number(u.orders),
      spentCents: Number(u.spentCents),
    })) as AdminUser[],

  orders: async (): Promise<Order[]> =>
    must<Row[]>(await db().from('orders').select('*').order('created_at', { ascending: false }).limit(500)).map(toOrder),

  laundries: async (): Promise<Laundry[]> =>
    must<Row[]>(await db().from('laundries').select('*, services(*)').order('created_at', { ascending: false })).map(toLaundry),

  reportedReviews: async (): Promise<ReportedReview[]> => {
    const rows = must<Row[]>(await db().from('review_reports').select('review_id, created_at, reviews(*)').eq('resolved', false).order('created_at'));
    const byReview = new Map<string, ReportedReview>();
    for (const r of rows) {
      if (!r.reviews) continue;
      const cur = byReview.get(r.review_id);
      if (cur) cur.reports += 1;
      else byReview.set(r.review_id, { review: toReview(r.reviews), reports: 1, firstReportedAt: Date.parse(r.created_at) });
    }
    return [...byReview.values()];
  },

  promos: async (): Promise<Promo[]> =>
    must<Row[]>(await db().from('promos').select('*').order('code')).map((p) => ({
      code: p.code,
      label: p.label,
      kind: p.kind,
      value: Number(p.value),
      maxCents: p.max_cents ?? undefined,
      firstOrderOnly: p.first_order_only,
      active: p.active,
    })),

  /** Returns null if the payments update (supabase/payments.sql) has not been installed yet. */
  paymentSettings: async (): Promise<AdminPaymentSettings | null> => {
    const { data, error } = await db().rpc('admin_payment_settings');
    if (error) {
      if (/Could not find the function|does not exist/i.test(error.message)) return null;
      throw error;
    }
    return data as AdminPaymentSettings;
  },
  payments: async (limit = 100): Promise<AdminPaymentRow[]> =>
    ((await rpc<Row[]>('admin_payments', { p_limit: limit })) ?? []).map((r) => ({ ...r, createdAt: Number(r.createdAt) })) as AdminPaymentRow[],
  orderPayments: async (orderId: string): Promise<OrderPayment[]> =>
    must<Row[]>(await db().from('payments').select('*').eq('order_id', orderId).order('created_at')).map(toPayment),

  /* -------------------------------- actions -------------------------------- */

  savePaymentSettings: (patch: Partial<Pick<AdminPaymentSettings, 'stripeEnabled' | 'cashEnabled' | 'demoEnabled' | 'cashMaxCents' | 'siteUrl'>> & { methods?: Partial<Record<OnlineMethod, boolean>> }) =>
    rpc<AdminPaymentSettings>('admin_save_payment_settings', { p: patch }),
  markCash: (orderId: string, collected: boolean) => rpc('admin_mark_cash', { p_order_id: orderId, p_collected: collected }),

  setLaundry: (id: string, patch: { verified?: boolean; featured?: boolean; acceptingOrders?: boolean; suspended?: boolean }) =>
    rpc('admin_set_laundry', { p_id: id, p: patch }),
  setUserSuspended: (id: string, suspended: boolean) => rpc('admin_set_user', { p_id: id, p_suspended: suspended }),
  grantCredit: (id: string, cents: number, reason: string) => rpc('admin_grant_credit', { p_id: id, p_cents: cents, p_reason: reason }),
  cancelOrder: (id: string, reason: string) => rpc('admin_cancel_order', { p_id: id, p_reason: reason }),
  resolveIssue: (orderId: string, note: string, creditCents: number) => rpc('admin_resolve_issue', { p_order_id: orderId, p_note: note, p_credit: creditCents }),
  moderateReview: (reviewId: string, remove: boolean) => rpc('admin_moderate_review', { p_review_id: reviewId, p_remove: remove }),
  savePromo: (p: Promo) =>
    rpc('admin_save_promo', {
      p: { code: p.code, label: p.label, kind: p.kind, value: p.value, maxCents: p.maxCents ?? '', firstOrderOnly: p.firstOrderOnly, active: p.active },
    }),
};

/**
 * Loads admin data, reloads whenever the screen comes back into focus, and keeps
 * itself fresh with Supabase Realtime (orders, laundries, reviews, reports).
 */
export function useAdminQuery<T>(fetcher: () => Promise<T>) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const fetchRef = useRef(fetcher);
  useEffect(() => {
    fetchRef.current = fetcher;
  });

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchRef.current());
      setError(undefined);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  useEffect(() => {
    if (!supabase) return;
    const s = supabase;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 600);
    };
    const channel = s
      .channel(`admin-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'laundries' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'review_reports' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, soon)
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      s.removeChannel(channel);
    };
  }, [refresh]);

  return { data, error, loading, refresh };
}

/** Runs an admin action and turns failures into readable text. */
export async function runAdmin(action: () => Promise<unknown>): Promise<string | null> {
  try {
    await action();
    return null;
  } catch (e) {
    return friendlyError(e);
  }
}
