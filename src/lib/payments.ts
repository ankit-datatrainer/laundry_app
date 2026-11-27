/**
 * Online payments (Stripe). The app never sees card details or Stripe keys: it asks the
 * "stripe" Edge Function (supabase/functions/stripe) for a Stripe Checkout page, opens it,
 * and reads the result back from the database. See PAYMENTS.md.
 */
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { supabase } from './supabase';
import type { Order } from './types';

type Json = Record<string, any>;

export interface SavedMethod {
  id: string;
  type?: string;
  label?: string;
  exp?: string;
}

const NOT_DEPLOYED = 'Online payment is not ready yet: the "stripe" function has not been deployed to Supabase. See PAYMENTS.md.';

/** Calls the payment function with the signed-in user's token and returns its JSON, or throws a readable error. */
export async function invokePayments<T = Json>(action: string, body: Json = {}): Promise<T> {
  if (!supabase) throw new Error('Online payment needs the app to be connected to Supabase.');
  const { data, error } = await supabase.functions.invoke('stripe', { body: { action, ...body } });
  if (error) {
    let msg = error.message ?? 'Payment service error';
    const res = (error as { context?: Response }).context;
    if (res && typeof res.json === 'function') {
      const status = res.status;
      const parsed = await res.json().catch(() => null);
      if (parsed?.error) msg = String(parsed.error);
      else if (status === 404) msg = NOT_DEPLOYED;
    }
    if (/Failed to send a request|Requested function was not found|FunctionsFetchError/i.test(msg)) msg = NOT_DEPLOYED;
    throw new Error(msg);
  }
  return data as T;
}

/** The website address Stripe sends people back to (the web app, or EXPO_PUBLIC_SITE_URL in the native apps). */
export const siteOrigin = () => (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : (process.env.EXPO_PUBLIC_SITE_URL ?? ''));

export type CheckoutOutcome = 'paid' | 'cancelled' | 'dismissed' | 'redirected';

/**
 * Opens Stripe Checkout for an unpaid order (or a balance due). On the web the page navigates to
 * Stripe and comes back to /payment-return. In the apps it opens an in-app browser that closes by
 * itself when Stripe sends the customer back.
 */
export async function startCheckout(orderId: string): Promise<CheckoutOutcome> {
  const appReturnUrl = Platform.OS === 'web' ? undefined : Linking.createURL('payment-return');
  const { url } = await invokePayments<{ url: string }>('checkout', { orderId, siteUrl: siteOrigin() || undefined, appReturnUrl });
  if (Platform.OS === 'web') {
    window.location.assign(url);
    return 'redirected';
  }
  const res = await WebBrowser.openAuthSessionAsync(url, appReturnUrl);
  await syncPayment(orderId).catch(() => undefined);
  if (res.type === 'success') return Linking.parse(res.url).queryParams?.status === 'success' ? 'paid' : 'cancelled';
  return 'dismissed';
}

/** Re-reads the order's payments from Stripe (used when the customer returns from the payment page). */
export const syncPayment = (orderId: string) => invokePayments<{ status: string; paymentStatus: string }>('sync', { orderId });

const lastSettle = new Map<string, number>();

/**
 * Whether the money on a Stripe order no longer matches its state: a hold to capture now that the
 * price is final, a hold to release after cancelling, or a difference to charge or refund.
 */
export function needsSettlement(o: Order): boolean {
  if (o.paymentMode !== 'stripe') return false;
  const held = o.amountHeldCents ?? 0;
  const paid = o.amountPaidCents ?? 0;
  if (o.status === 'cancelled' || o.status === 'declined') return held > 0 || (paid > 0 && o.paymentStatus === 'paid');
  if (o.status === 'awaiting_payment' || o.status === 'placed' || o.estimated) return false;
  if (o.paymentStatus === 'balance_due' || o.paymentStatus === 'partially_refunded' || o.paymentStatus === 'refunded') return false;
  return held > 0 || paid !== o.pricing.totalCents;
}

/** Asks the server to settle the order's payment. Throttled per order unless forced; safe to repeat. */
export async function settlePayment(orderId: string, force = false) {
  const now = Date.now();
  if (!force && now - (lastSettle.get(orderId) ?? 0) < 60_000) return null;
  lastSettle.set(orderId, now);
  return invokePayments<{ status: string; paymentStatus: string; actions: string[]; problems?: string[]; waiting?: boolean }>('settle', { orderId });
}

export const listSavedMethods = () => invokePayments<{ methods: SavedMethod[] }>('methods').then((r) => r.methods ?? []);
export const removeSavedMethod = (paymentMethodId: string) => invokePayments('detach', { paymentMethodId });

/** Super admin: Stripe connection and refunds (the server checks the admin role again). */
export const adminStripe = {
  connect: (secretKey: string, siteUrl?: string) =>
    invokePayments<{ ok: boolean; mode: 'test' | 'live'; accountName: string; warnings: string[] }>('admin_connect', { secretKey, siteUrl: siteUrl || siteOrigin() || undefined }),
  sync: () => invokePayments<{ ok: boolean; warnings: string[] }>('admin_sync'),
  disconnect: () => invokePayments('admin_disconnect'),
  refund: (orderId: string, amountCents: number, note: string) => invokePayments('admin_refund', { orderId, amountCents, note }),
  settle: (orderId: string) => settlePayment(orderId, true),
  sync1: (orderId: string) => syncPayment(orderId),
};

/** Link to a payment in the Stripe Dashboard. */
export const stripeDashboardUrl = (paymentIntentId: string, livemode: boolean) =>
  `https://dashboard.stripe.com/${livemode ? '' : 'test/'}payments/${paymentIntentId}`;
