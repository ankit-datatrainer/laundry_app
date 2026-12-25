import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';

import { AdminState, KV } from '@/components/admin-ui';
import { carePrefsSummary } from '@/components/CarePrefsEditor';
import { RouteCosts } from '@/components/RouteCosts';
import { PilotPanel } from '@/components/PilotPanel';
import { StatusBadge, Timeline } from '@/components/domain';
import { Sheet, confirm, toast } from '@/components/overlays';
import { Badge, Button, Card, Chip, Divider, EmptyState, Field, Gap, Header, Icon, IconName, Notice, PriceRow, Row, Screen, SectionTitle, T, Tap } from '@/components/ui';
import { admin, runAdmin, useAdminQuery } from '@/lib/admin';
import { friendlyError } from '@/lib/cloud';
import { PAYMENT_META, STATUS_META, pilotLabel, addressFull, fullDate, clock, isActive, money, qtyLabel, shortDate, slotLabel, timeAgo } from '@/lib/format';
import { partnerPayout } from '@/lib/pricing';
import { adminStripe, needsSettlement, stripeDashboardUrl } from '@/lib/payments';
import type { Order, OrderPayment, PaymentMode } from '@/lib/types';
import { spacing } from '@/theme';

const CREDITS = [0, 500, 1000, 2000];

type Tone = 'info' | 'success' | 'warning' | 'danger' | 'neutral';
type PayBusy = 'sync' | 'settle' | 'refund' | 'cash' | null;

const HOW_PAID: Record<PaymentMode, string> = { stripe: 'Online (Stripe)', cash: 'Cash on delivery', demo: 'Test card (no real money)' };

/** The payment function reports what it did as "captured 4520", "released 1000", "refunded 500" or "charged 300". */
function settleSummary(actions: string[]) {
  const parts = actions.map((a) => {
    const [verb, amount] = a.split(' ');
    const cents = Number(amount);
    return Number.isFinite(cents) && verb ? `${verb} ${money(cents)}` : a;
  });
  if (!parts.length) return '';
  const text = parts.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** One payment as the admin should read it. */
function paymentState(p: OrderPayment): { label: string; tone: Tone } {
  if (p.provider === 'cash') return p.capturedCents > 0 ? { label: 'Cash collected', tone: 'success' } : { label: 'Cash due', tone: 'warning' };
  if (p.refundedCents > 0) return p.refundedCents >= p.capturedCents ? { label: 'Refunded', tone: 'neutral' } : { label: 'Partly refunded', tone: 'info' };
  if (p.status === 'requires_capture') return { label: 'Held', tone: 'info' };
  if (p.status === 'succeeded') return { label: 'Captured', tone: 'success' };
  if (p.status === 'processing') return { label: 'Processing', tone: 'warning' };
  if (p.status === 'canceled') return p.failureMessage ? { label: 'Failed', tone: 'danger' } : { label: 'Released', tone: 'neutral' };
  if (p.status === 'open') return { label: 'Checkout open', tone: 'warning' };
  if (p.status === 'expired') return { label: 'Expired', tone: 'neutral' };
  if (p.failureMessage) return { label: 'Failed', tone: 'danger' };
  return { label: 'Waiting', tone: 'warning' };
}

const kindLabel = (p: OrderPayment) => (p.kind === 'cash' ? 'Cash' : p.kind === 'balance' ? 'Balance' : p.capturedCents > 0 ? 'Final amount' : 'Checkout hold');
const words = (s?: string) => (s ?? '').replace(/_/g, ' ').trim();

function disputeNotice(d: NonNullable<Order['dispute']>): { tone: Tone; title?: string; text: string } {
  const amount = d.amountCents ? money(d.amountCents) : '';
  if (d.status === 'won' || d.status === 'lost') {
    const facts = [words(d.reason), amount].filter(Boolean).join(', ');
    return d.status === 'won'
      ? { tone: 'success', title: 'Dispute won', text: `The bank decided in your favour${facts ? ` (${facts})` : ''}.` }
      : { tone: 'danger', title: 'Dispute lost', text: `The bank returned the money to the customer${facts ? ` (${facts})` : ''}.` };
  }
  const facts = [words(d.status), words(d.reason), amount].filter(Boolean).join(', ');
  return { tone: 'danger', text: `Payment disputed${facts ? ` (${facts})` : ''}. Respond in the Stripe Dashboard${d.evidenceDueBy ? ` before ${fullDate(d.evidenceDueBy)}` : ''}.` };
}

const openUrl = (url: string) => {
  Linking.openURL(url).catch(() => toast('Could not open the link', 'error'));
};

function LinkButton({ label, url }: { label: string; url: string }) {
  return (
    <Pressable
      onPress={() => openUrl(url)}
      accessibilityRole="link"
      accessibilityLabel={label}
      hitSlop={10}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, opacity: pressed ? 0.6 : 1 })}>
      <T v="smallBold" c="primary">
        {label}
      </T>
      <Icon name="open-outline" size={14} color="primary" />
    </Pressable>
  );
}

function PaymentItem({ p }: { p: OrderPayment }) {
  const state = paymentState(p);
  const amounts = [
    `Amount ${money(p.amountCents)}`,
    p.capturableCents > 0 ? `on hold ${money(p.capturableCents)}` : '',
    p.provider === 'stripe' && p.capturedCents > 0 ? `captured ${money(p.capturedCents)}` : '',
    p.refundedCents > 0 ? `refunded ${money(p.refundedCents)}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={{ paddingVertical: spacing.md, gap: 4 }}>
      <Row between>
        <T v="bodyBold" style={{ flex: 1 }}>
          {kindLabel(p)}
        </T>
        <Badge label={state.label} tone={state.tone} />
      </Row>
      <T v="small" c="textSecondary">
        {p.methodLabel || (p.provider === 'cash' ? 'Cash' : 'Card or wallet')} · {shortDate(p.createdAt)}, {clock(p.createdAt)}
        {p.provider === 'stripe' && !p.livemode ? ' · Test' : ''}
      </T>
      <T v="caption" c="textTertiary">
        {amounts}
      </T>
      {!!p.failureMessage && (
        <T v="small" c="danger">
          {p.failureMessage}
        </T>
      )}
      {(!!p.receiptUrl || !!p.paymentIntentId) && (
        <Row gap={spacing.lg}>
          {!!p.receiptUrl && <LinkButton label="Receipt" url={p.receiptUrl} />}
          {!!p.paymentIntentId && <LinkButton label="View in Stripe" url={stripeDashboardUrl(p.paymentIntentId, p.livemode)} />}
        </Row>
      )}
    </View>
  );
}

export default function AdminOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, refresh } = useAdminQuery(admin.orders);
  const pays = useAdminQuery(() => admin.orderPayments(id));
  const order = data?.find((o) => o.id === id);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [resolveOpen, setResolveOpen] = useState(false);
  const [note, setNote] = useState('');
  const [credit, setCredit] = useState(0);
  const [custom, setCustom] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [payBusy, setPayBusy] = useState<PayBusy>(null);
  const [payError, setPayError] = useState('');
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundNote, setRefundNote] = useState('');
  const [refundError, setRefundError] = useState('');

  if (!data || !order)
    return (
      <Screen header={<Header title="Order" />}>
        {!data ? <AdminState loading={loading} error={error} onRetry={refresh} /> : <EmptyState icon="receipt-outline" title="Order not found" body="It may have been removed." />}
      </Screen>
    );

  const p = order.pricing;
  const payout = order.pilot?.partnerCents ?? partnerPayout(p);
  const platform = p.serviceFeeCents + p.subtotalCents + p.expressFeeCents - payout;
  const issueOpen = !!order.issue && !order.issue.resolved;
  const creditCents = custom ? Math.round(Number(custom) * 100) : credit;

  const isStripe = order.paymentMode === 'stripe';
  const isCash = order.paymentMode === 'cash';
  const held = order.amountHeldCents ?? 0;
  const paid = order.amountPaidCents ?? 0;
  const refunded = order.amountRefundedCents ?? 0;
  const due = order.balanceDueCents ?? 0;
  const payMeta = PAYMENT_META[order.paymentStatus ?? 'none'];
  const ended = order.status === 'cancelled' || order.status === 'declined';
  const canSettle = isStripe && (needsSettlement(order) || held > 0);
  const dispute = order.dispute ? disputeNotice(order.dispute) : null;
  const disputeOpen = !!order.dispute && order.dispute.status !== 'won' && order.dispute.status !== 'lost';
  const refundCents = Math.round(Number(refundAmount) * 100);
  const refundValid = refundAmount.trim() !== '' && Number.isFinite(refundCents) && refundCents > 0 && refundCents <= paid;
  const reload = () => {
    void refresh();
    void pays.refresh();
  };

  const doCancel = async () => {
    const yes = await confirm({
      title: `Cancel ${order.number}?`,
      message: `The customer and the laundry are notified, and any credit used is returned.${isStripe ? ' Any hold on their card is released and any payment is refunded.' : ''} This cannot be undone.`,
      confirmLabel: 'Cancel order',
      destructive: true,
      icon: 'close-circle-outline',
    });
    if (!yes) return;
    setBusy(true);
    const err = await runAdmin(() => admin.cancelOrder(order.id, reason));
    if (err) {
      setBusy(false);
      return toast(err, 'error');
    }
    // The cancel counts on its own. Releasing the hold or refunding is a second step that can fail separately.
    let settled = '';
    let settleError = '';
    if (isStripe) {
      try {
        settled = settleSummary((await adminStripe.settle(order.id))?.actions ?? []);
      } catch (e) {
        settleError = friendlyError(e);
      }
    }
    setBusy(false);
    setCancelOpen(false);
    if (settleError) {
      setPayError(`The order is cancelled, but its payment was not settled: ${settleError.replace(/\.?$/, '.')} Try Settle payment now.`);
      toast('Order cancelled, but the payment was not settled. See Payment.', 'error');
    } else {
      toast(settled ? `Order cancelled. ${settled}` : 'Order cancelled and customer notified');
    }
    reload();
  };

  const syncStripe = async () => {
    setPayBusy('sync');
    try {
      await adminStripe.sync1(order.id);
      setPayError('');
      toast('Payment synced with Stripe');
    } catch (e) {
      toast(friendlyError(e), 'error');
    }
    setPayBusy(null);
    reload();
  };

  const settleNow = async () => {
    setPayBusy('settle');
    try {
      const res = await adminStripe.settle(order.id);
      setPayError('');
      if (res?.waiting) toast('The price is not final yet. Settle after the laundry weighs the order.', 'info');
      else if (res?.problems?.length) {
        setPayError(`Stripe: ${res.problems.join(' ')}`);
        toast('Part of the payment could not be settled. See Payment.', 'error');
      } else toast(settleSummary(res?.actions ?? []) || 'Nothing to change: the payment already matches the order');
    } catch (e) {
      setPayError(friendlyError(e));
      toast('The payment could not be settled', 'error');
    }
    setPayBusy(null);
    reload();
  };

  const openRefund = () => {
    setRefundAmount((paid / 100).toFixed(2));
    setRefundNote('');
    setRefundError('');
    setRefundOpen(true);
  };

  const doRefund = async () => {
    if (!refundValid) return setRefundError(`Enter an amount from $0.01 to ${money(paid)}.`);
    setPayBusy('refund');
    try {
      await adminStripe.refund(order.id, refundCents, refundNote.trim());
      setRefundOpen(false);
      toast(`Refunded ${money(refundCents)} to the customer`);
    } catch (e) {
      setRefundError(friendlyError(e));
    }
    setPayBusy(null);
    reload();
  };

  const markCash = async (collected: boolean) => {
    if (!collected) {
      const yes = await confirm({
        title: 'Mark cash as not collected?',
        message: 'The order goes back to cash due, so the customer owes the full amount again.',
        confirmLabel: 'Mark not collected',
        destructive: true,
        icon: 'cash-outline',
      });
      if (!yes) return;
    }
    setPayBusy('cash');
    const err = await runAdmin(() => admin.markCash(order.id, collected));
    setPayBusy(null);
    if (err) return toast(err, 'error');
    toast(collected ? 'Cash marked as collected' : 'Cash marked as not collected');
    reload();
  };

  const doResolve = async () => {
    if (note.trim().length < 5) return setFormError('Write a short note for the customer.');
    if (custom && (!Number.isFinite(Number(custom)) || Number(custom) < 0 || Number(custom) > 500)) return setFormError('Credit must be between $0 and $500.');
    setBusy(true);
    const err = await runAdmin(() => admin.resolveIssue(order.id, note, creditCents));
    setBusy(false);
    if (err) return setFormError(err);
    setResolveOpen(false);
    toast(creditCents ? `Resolved with ${money(creditCents)} credit` : 'Issue resolved');
    void refresh();
  };

  return (
    <Screen keyboard header={<Header title={`Order ${order.number}`} subtitle={`${fullDate(order.createdAt)} at ${clock(order.createdAt)}`} />}>
      <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
        <StatusBadge order={order} status={order.status} />
        {order.speed === 'express' && <Badge label="Express" tone="warning" icon="flash" />}
        {order.simulated && <Badge label="Demo laundry" />}
        {issueOpen && <Badge label="Open issue" tone="danger" icon="alert-circle" />}
        {disputeOpen && <Badge label="Payment disputed" tone="danger" icon="alert-circle" />}
        {order.paymentStatus === 'balance_due' && <Badge label="Balance due" tone="danger" icon="card" />}
      </Row>
      <T v="display" style={{ marginTop: spacing.sm }}>
        {money(p.totalCents)}
      </T>
      <T c="textSecondary">
        {pilotLabel(order) ?? STATUS_META[order.status].label} · updated {timeAgo(order.timeline[order.timeline.length - 1]?.at ?? order.createdAt)}
        {order.cancelReason ? ` · ${order.cancelReason}` : ''}
      </T>

      <PilotPanel order={order} role="admin" refresh={refresh} />
      {order.issue && (
        <View style={{ marginTop: spacing.lg }}>
          <Notice
            tone={issueOpen ? 'danger' : 'success'}
            icon={issueOpen ? 'alert-circle-outline' : 'checkmark-circle-outline'}
            title={`${issueOpen ? 'Issue reported' : 'Issue resolved'}: ${order.issue.kind}`}
            text={
              issueOpen
                ? `“${order.issue.details}” · ${timeAgo(order.issue.at)}`
                : `${order.issue.resolution || 'Resolved by support.'}${order.issue.creditCents ? ` Credit given: ${money(order.issue.creditCents)}.` : ''}`
            }
          />
        </View>
      )}

      {(isActive(order.status) || issueOpen) && (
        <View style={{ gap: spacing.sm, marginTop: spacing.lg }}>
          {issueOpen && <Button label="Resolve issue" variant="ink" icon="checkmark-circle-outline" onPress={() => (setFormError(''), setResolveOpen(true))} />}
          {isActive(order.status) && <Button label="Cancel and refund" variant="danger" icon="close-circle-outline" size="md" onPress={() => setCancelOpen(true)} />}
        </View>
      )}

      <SectionTitle title="People" />
      <Card>
        <Tap
          feedback={false}
          disabled={!order.customerPhone}
          onPress={() => Linking.openURL(`tel:${order.customerPhone.replace(/\D/g, '')}`).catch(() => toast('Calling is not available here', 'info'))}
          accessibilityLabel={`Customer ${order.customerName}${order.customerPhone ? `, call ${order.customerPhone}` : ''}`}>
          <KV label="Customer" value={`${order.customerName}${order.customerPhone ? ` · ${order.customerPhone}` : ''}`} />
        </Tap>
        <Divider />
        <Tap feedback={false} disabled={!order.laundryId} onPress={() => router.push({ pathname: '/admin-laundry/[id]', params: { id: order.laundryId } })} accessibilityLabel={`Laundry ${order.laundryName}`}>
          <KV label="Laundry" value={order.laundryName} />
        </Tap>
        <Divider />
        <KV label="Driver" value={[order.driver.name, order.driver.vehicle, order.driver.phone].filter(Boolean).join(' · ')} />
        {order.customerId ? (
          <>
            <Divider />
            <Tap feedback={false} onPress={() => router.push({ pathname: '/admin-user/[id]', params: { id: order.customerId } })} accessibilityLabel="Open customer account">
              <KV label="Account" value="Open customer" />
            </Tap>
          </>
        ) : null}
      </Card>

      <SectionTitle title="Schedule" />
      <Card>
        <KV label="Pickup" value={slotLabel(order.pickup)} />
        <Divider />
        <KV label="Delivery" value={slotLabel(order.delivery)} />
        <Divider />
        <KV label={order.address.label} value={addressFull(order.address)} />
        {!!order.address.instructions && (
          <T v="caption" c="textTertiary" style={{ paddingBottom: spacing.sm }}>
            Driver note: {order.address.instructions}
          </T>
        )}
      </Card>

      <SectionTitle title="Items and care" />
      <Card>
        {order.lines.map((l) => (
          <PriceRow key={l.itemId} label={`${qtyLabel(l.qty, l.unit)} · ${l.name}`} value={money(Math.round(l.priceCents * l.qty))} />
        ))}
        <Row gap={6} style={{ flexWrap: 'wrap', marginTop: spacing.sm }}>
          {carePrefsSummary(order.carePrefs).map((c) => (
            <Badge key={c} label={c} />
          ))}
        </Row>
        {!!order.carePrefs.notes && (
          <T v="small" c="textSecondary" style={{ marginTop: spacing.sm }}>
            “{order.carePrefs.notes}”
          </T>
        )}
        {order.actualWeightLb !== undefined && (
          <T v="small" c="textSecondary" style={{ marginTop: spacing.sm }}>
            Weighed at {order.actualWeightLb} lb
          </T>
        )}
      </Card>

      <SectionTitle title="Money" />
      <Card>
        <PriceRow label="Subtotal" value={money(p.subtotalCents)} />
        {p.expressFeeCents > 0 && <PriceRow label="Express" value={money(p.expressFeeCents)} />}
        <PriceRow label="Pickup & delivery" value={p.deliveryFeeCents ? money(p.deliveryFeeCents) : 'Free'} />
        <PriceRow label="Service fee" value={money(p.serviceFeeCents)} />
        {p.discountCents > 0 && <PriceRow label={`Promo ${order.promoCode ?? ''}`} value={`-${money(p.discountCents)}`} tone="success" />}
        {p.creditCents > 0 && <PriceRow label="Credit" value={`-${money(p.creditCents)}`} tone="success" />}
        <PriceRow label="Tax" value={money(p.taxCents)} />
        {p.tipCents > 0 && <PriceRow label="Driver tip" value={money(p.tipCents)} />}
        <Divider style={{ marginVertical: spacing.sm }} />
        <PriceRow label="Customer total" value={money(p.totalCents)} bold />
        <PriceRow label="Platform revenue" value={money(platform)} hint="Service fee + 15% commission" tone="success" />
        <PriceRow label="Laundry payout" value={money(payout)} />
      </Card>

      {!!order.pilot?.completedAt && <RouteCosts key={order.id} order={order} payout={payout} />}
      <SectionTitle title="Payment" />
      <Card style={{ gap: spacing.md }}>
        <Row gap={spacing.md}>
          <View style={{ flex: 1 }}>
            <T v="title">{HOW_PAID[order.paymentMode ?? 'demo']}</T>
            <T v="small" c="textSecondary">
              {order.paymentLabel}
            </T>
          </View>
          <Badge label={payMeta.label} tone={payMeta.tone} icon={payMeta.icon as IconName} />
        </Row>
        {order.status === 'awaiting_payment' && (
          <Notice
            tone="warning"
            icon="time-outline"
            text={`The customer has not finished paying, so the laundry does not see this order yet.${order.paymentExpiresAt ? ` It is cancelled automatically if it is not paid by ${shortDate(order.paymentExpiresAt)}, ${clock(order.paymentExpiresAt)}.` : ''}`}
          />
        )}
        {dispute && <Notice tone={dispute.tone} icon="alert-circle-outline" title={dispute.title} text={dispute.text} />}
        {!!payError && <Notice tone="danger" icon="alert-circle-outline" text={payError} />}
        <View>
          <PriceRow label="Order total" value={money(p.totalCents)} hint={order.estimated ? 'Estimate until the laundry weighs the order' : undefined} />
          {held > 0 && <PriceRow label="On hold" value={money(held)} />}
          {paid > 0 && <PriceRow label="Collected" value={money(paid)} tone="success" />}
          {refunded > 0 && <PriceRow label="Refunded" value={money(refunded)} />}
          {due > 0 && <PriceRow label="Balance due" value={money(due)} tone="danger" />}
        </View>

        {(isStripe || isCash) && (
          <View>
            <Divider />
            {pays.data ? (
              pays.data.length === 0 ? (
                <T v="small" c="textSecondary" style={{ paddingTop: spacing.md }}>
                  {isCash ? 'No cash recorded yet. It is recorded when the order is delivered.' : 'No payment attempts yet.'}
                </T>
              ) : (
                pays.data.map((x, i) => (
                  <View key={x.id}>
                    {i > 0 && <Divider />}
                    <PaymentItem p={x} />
                  </View>
                ))
              )
            ) : (
              <T v="small" c={pays.error ? 'danger' : 'textSecondary'} style={{ paddingTop: spacing.md }}>
                {pays.error ? `Could not load payments: ${pays.error}` : 'Loading payments'}
              </T>
            )}
          </View>
        )}

        {isStripe && (
          <View style={{ gap: spacing.sm }}>
            {canSettle && (
              <View style={{ gap: 6 }}>
                <Button label="Settle payment now" variant="ink" size="md" icon="swap-horizontal" loading={payBusy === 'settle'} disabled={!!payBusy && payBusy !== 'settle'} onPress={settleNow} />
                <T v="caption" c="textTertiary">
                  Captures the final amount, releases the rest, and refunds or charges any difference.
                </T>
              </View>
            )}
            {paid > 0 && <Button label="Refund to card…" variant="secondary" size="md" icon="return-down-back-outline" disabled={!!payBusy} onPress={openRefund} />}
            <Button label="Sync with Stripe" variant="secondary" size="md" icon="sync-outline" loading={payBusy === 'sync'} disabled={!!payBusy && payBusy !== 'sync'} onPress={syncStripe} />
          </View>
        )}
        {isCash &&
          (order.paymentStatus === 'cash_collected' ? (
            <Button label="Mark cash not collected" variant="secondary" size="md" icon="close-circle-outline" loading={payBusy === 'cash'} onPress={() => markCash(false)} />
          ) : !ended ? (
            <Button label="Mark cash collected" variant="ink" size="md" icon="cash-outline" loading={payBusy === 'cash'} onPress={() => markCash(true)} />
          ) : null)}
      </Card>

      <SectionTitle title="Timeline" />
      <Card>
        <Timeline order={order} />
      </Card>
      <Gap h={spacing.huge} />

      <Sheet visible={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel and refund" subtitle="Use this for duplicates, fraud or a laundry that cannot fulfil the order." footer={<Button label="Cancel order" variant="danger" loading={busy} onPress={doCancel} />}>
        <Field label="Reason (shown to the customer)" value={reason} onChangeText={setReason} placeholder="Duplicate order" maxLength={120} />
      </Sheet>

      <Sheet visible={resolveOpen} onClose={() => setResolveOpen(false)} title="Resolve issue" subtitle={order.issue ? `${order.issue.kind}: “${order.issue.details}”` : undefined} footer={<Button label={creditCents ? `Resolve and give ${money(creditCents)}` : 'Resolve issue'} variant="ink" loading={busy} onPress={doResolve} />}>
        <View style={{ gap: spacing.lg }}>
          <Field label="Note to the customer" value={note} onChangeText={(t) => (setNote(t), setFormError(''))} placeholder="We found your missing item and will return it tomorrow." multiline maxLength={500} />
          <View style={{ gap: spacing.sm }}>
            <T v="smallBold" c="textSecondary">
              Goodwill credit
            </T>
            <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
              {CREDITS.map((c) => (
                <Chip key={c} label={c ? money(c) : 'None'} selected={!custom && credit === c} onPress={() => (setCredit(c), setCustom(''))} />
              ))}
            </Row>
            <Field value={custom} onChangeText={(t) => (setCustom(t.replace(/[^0-9.]/g, '')), setFormError(''))} placeholder="Other amount in dollars" keyboardType="decimal-pad" />
          </View>
          {!!formError && <Notice tone="danger" text={formError} />}
        </View>
      </Sheet>

      <Sheet
        visible={refundOpen}
        onClose={() => setRefundOpen(false)}
        title="Refund to card"
        subtitle={`${money(paid)} was collected on this order.`}
        footer={<Button label={refundValid ? `Refund ${money(refundCents)}` : 'Refund'} variant="ink" icon="return-down-back-outline" loading={payBusy === 'refund'} onPress={doRefund} />}>
        <View style={{ gap: spacing.lg }}>
          <Field
            label="Amount in dollars"
            value={refundAmount}
            onChangeText={(t) => (setRefundAmount(t.replace(/[^0-9.]/g, '')), setRefundError(''))}
            keyboardType="decimal-pad"
            icon="logo-usd"
            placeholder={(paid / 100).toFixed(2)}
            maxLength={9}
          />
          <Field label="Note for the customer (optional)" value={refundNote} onChangeText={setRefundNote} placeholder="Sorry about the late delivery" multiline maxLength={300} />
          <T v="small" c="textSecondary">
            The money goes back to the card or wallet the customer paid with. It can take 5 to 10 business days to show on their statement.
          </T>
          {!!refundError && <Notice tone="danger" text={refundError} />}
        </View>
      </Sheet>
    </Screen>
  );
}
