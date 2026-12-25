import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';

import { carePrefsSummary } from '@/components/CarePrefsEditor';
import { Monogram } from '@/components/Cover';
import { PilotPanel } from '@/components/PilotPanel';
import { StatusBadge, Timeline } from '@/components/domain';
import { Sheet, confirm, toast } from '@/components/overlays';
import { TrackingMap, useDriverProgress } from '@/components/TrackingMap';
import { Avatar, Badge, Button, Card, Divider, EmptyState, Field, Gap, Header, Icon, IconButton, IconName, Notice, OptionCard, PriceRow, RatingInline, Row, Screen, T, Tap } from '@/components/ui';
import { Brand, Business } from '@/config/brand';
import { cloud } from '@/lib/cloud';
import { PAYMENT_META, STATUS_META, pilotLabel, addressFull, canCancel, clock, fullDate, isActive, money, qtyLabel, slotLabel } from '@/lib/format';
import { startCheckout } from '@/lib/payments';
import { cloudEnabled } from '@/lib/supabase';
import type { Order, OrderPayment } from '@/lib/types';
import { useApp, useLaundry, useOrder } from '@/store';
import { radius, spacing, useTheme } from '@/theme';

const CANCEL_REASONS = ['I booked the wrong time', 'I no longer need it', 'I found another option', 'Something else'];
const ISSUE_KINDS: { key: string; icon: IconName }[] = [
  { key: 'Item missing', icon: 'help-circle-outline' },
  { key: 'Item damaged', icon: 'alert-circle-outline' },
  { key: 'Not clean enough', icon: 'water-outline' },
  { key: 'Late pickup or delivery', icon: 'time-outline' },
  { key: 'Wrong charge', icon: 'card-outline' },
  { key: 'Something else', icon: 'chatbubble-ellipses-outline' },
];

export default function OrderScreen() {
  const { id, placed } = useLocalSearchParams<{ id: string; placed?: string }>();
  const order = useOrder(id);
  if (!order)
    return (
      <Screen header={<Header title="Order" onBack={() => router.replace('/orders')} />}>
        <EmptyState icon="receipt-outline" title="Order not found" body="We could not find this order on your account." action="See your orders" onAction={() => router.replace('/orders')} />
      </Screen>
    );
  return <OrderBody o={order} placed={placed === '1'} />;
}

function OrderBody({ o, placed }: { o: Order; placed: boolean }) {
  const { colors } = useTheme();
  const laundry = useLaundry(o.laundryId);
  const cancelOrder = useApp((s) => s.cancelOrder);
  const reportIssue = useApp((s) => s.reportIssue);
  const reorder = useApp((s) => s.reorder);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState(CANCEL_REASONS[0]);
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueKind, setIssueKind] = useState(ISSUE_KINDS[0].key);
  const [issueText, setIssueText] = useState('');
  const [issueError, setIssueError] = useState('');
  const [justPlaced, setJustPlaced] = useState(placed);
  const [openedAt] = useState(() => Date.now());
  const meta = STATUS_META[o.status];
  const active = isActive(o.status);
  const { moving, t, etaMin } = useDriverProgress(o);
  const showDriver = (o.status === 'ready' && o.pilot?.returnAssigned) || (!(o.status === 'picked_up' && o.pilot?.receivedAt) && ['driver_to_pickup', 'picked_up', 'out_for_delivery'].includes(o.status));
  const received = o.status === 'picked_up' && o.pilot?.receivedAt;
  const returning = ['ready', 'processing', 'out_for_delivery', 'picked_up'].includes(o.status);
  const delivered = o.timeline.find((x) => x.status === 'delivered');
  const claimOpen = !!delivered && openedAt - delivered.at < Business.claimWindowDays * 86400000;
  const canReport = !o.issue && (active ? o.status !== 'placed' && o.status !== 'awaiting_payment' : o.status === 'delivered' && claimOpen);
  const contact = (kind: 'tel' | 'sms') => Linking.openURL(`${kind}:${o.driver.phone.replace(/\D/g, '')}`).catch(() => toast(`${kind === 'tel' ? 'Calling' : 'Texting'} is not available on this device`, 'info'));

  const headline = o.pilot ? pilotLabel(o) ?? meta.label :
    o.status === 'driver_to_pickup' ? `Arriving in about ${etaMin} min` : o.status === 'out_for_delivery' ? `Back with you in about ${etaMin} min` : meta.label;

  return (
    <Screen
      header={
        <Header
          title={`Order ${o.number}`}
          subtitle={fullDate(o.createdAt)}
          onBack={() => (router.canGoBack() ? router.back() : router.replace('/orders'))}
          right={<IconButton name="help-buoy-outline" label="Help" onPress={() => router.push('/help')} />}
        />
      }
      footer={
        o.status === 'delivered' && o.pilot && !o.pilot.completedAt ? undefined : o.status === 'delivered' && !o.rated ? (
          <Button label={`Rate ${o.laundryName}`} icon="star" onPress={() => router.push({ pathname: '/rate/[id]', params: { id: o.id } })} />
        ) : !active ? (
          <Button
            label="Order again"
            icon="refresh"
            onPress={() => {
              if (reorder(o.id)) router.push('/basket');
              else toast('These services are no longer available', 'error');
            }}
          />
        ) : undefined
      }>
      {justPlaced && (o.status === 'placed' || o.status === 'confirmed') && (
        <Animated.View entering={ZoomIn.duration(320)} style={{ marginBottom: spacing.md }}>
          <View style={{ backgroundColor: colors.accent, borderRadius: radius.xl, padding: spacing.lg, flexDirection: 'row', gap: spacing.md, alignItems: 'center' }} accessibilityLiveRegion="polite">
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.onAccent, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="checkmark" size={26} color={colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <T v="h3" c="onAccent">
                Order placed
              </T>
              <T v="small" c="onAccent">
                Pickup {slotLabel(o.pickup)}. We will notify you at every step.
              </T>
            </View>
            <IconButton name="close" label="Dismiss" tone="clear" size={32} color="onAccent" onPress={() => setJustPlaced(false)} />
          </View>
        </Animated.View>
      )}

      {/* Status hero */}
      <Animated.View entering={FadeInDown.duration(350)}>
        <Row gap={spacing.sm} style={{ marginBottom: spacing.sm }}>
          <StatusBadge order={o} status={o.status} />
          {o.speed === 'express' && <Badge label="Express" tone="warning" icon="flash" />}
        </Row>
        <T v="display" accessibilityRole="header" accessibilityLiveRegion="polite">
          {headline}
        </T>
        <T c="textSecondary" style={{ marginTop: 4 }}>
          {received ? 'The laundry has checked in your bags.' : o.status === 'cancelled' && o.cancelReason ? `${meta.customer}. Reason: ${o.cancelReason}.` : meta.customer}
        </T>
      </Animated.View>

      <PilotPanel order={o} role="customer" />
      <Gap />
      {moving ? (
        <TrackingMap order={o} t={t} />
      ) : (
        active && (
          <Card style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={meta.icon as IconName} size={26} color={colors.onPrimarySoft} />
            </View>
            <View style={{ flex: 1 }}>
              <T v="caption" c="textTertiary">
                {returning ? 'DELIVERY WINDOW' : 'PICKUP WINDOW'}
              </T>
              <T v="h3">{slotLabel(returning ? o.delivery : o.pickup)}</T>
            </View>
          </Card>
        )
      )}

      {(o.paymentMode === 'stripe' || o.paymentMode === 'cash') && <PaymentPanel o={o} />}

      {!!o.pilot?.rules && <Notice title="Service rules at booking" text={o.pilot.rules} />}
      {showDriver && (
        <Card style={{ marginTop: spacing.md }}>
          <Row gap={spacing.md}>
            <Avatar name={o.driver.name} tone="ink" size={48} />
            <View style={{ flex: 1 }}>
              <Row gap={spacing.sm}>
                <T v="title">{o.driver.name}</T>
                {o.driver.rating > 0 && <RatingInline rating={o.driver.rating} />}
              </Row>
              <T v="small" c="textSecondary">
                {o.driver.vehicle} · {o.driver.plate}
              </T>
            </View>
            <IconButton name="chatbubble-outline" label={`Text ${o.driver.name}`} tone="muted" onPress={() => contact('sms')} />
            <IconButton name="call-outline" label={`Call ${o.driver.name}`} tone="muted" onPress={() => contact('tel')} />
          </Row>
        </Card>
      )}

      {!cloudEnabled && !o.simulated && o.status === 'placed' && (
        <View style={{ marginTop: spacing.md }}>
          <Notice icon="bulb-outline" tone="info" title="Demo tip" text="This laundry is run by the demo partner account on this device. Sign out and open the Laundry partner demo to accept and progress this order." />
        </View>
      )}

      {o.issue && (
        <View style={{ marginTop: spacing.md }}>
          <Notice icon="chatbubbles-outline" tone="warning" title={`Issue reported: ${o.issue.kind}`} text={`Our care team replies within one business day at the email on your account. Reference ${o.number}.`} />
        </View>
      )}

      {/* Weigh-in */}
      {!o.pilot?.proposal && o.lines.some((l) => l.unit === 'lb') && o.status !== 'cancelled' && o.status !== 'declined' && (
        <Card style={{ marginTop: spacing.md }}>
          <Row gap={spacing.md}>
            <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: o.estimated ? colors.muted : colors.successSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="scale-outline" size={22} color={o.estimated ? colors.textSecondary : colors.success} />
            </View>
            <View style={{ flex: 1 }}>
              <T v="title">{o.estimated ? 'Waiting for weigh-in' : `Weighed at ${o.actualWeightLb} lb`}</T>
              <T v="small" c="textSecondary">
                {o.estimated ? 'Your total is an estimate until the laundry weighs your load.' : `Final total ${money(o.pricing.totalCents)}. Only the final amount is charged.`}
              </T>
            </View>
          </Row>
        </Card>
      )}

      <Card style={{ marginTop: spacing.md }}>
        <T v="h3" accessibilityRole="header" style={{ marginBottom: spacing.md }}>
          Progress
        </T>
        <Timeline order={o} />
      </Card>

      {/* Details */}
      <Card style={{ marginTop: spacing.md, gap: spacing.md }}>
        <Tap onPress={() => router.push({ pathname: '/laundry/[id]', params: { id: o.laundryId } })} feedback={false} accessibilityLabel={`View ${o.laundryName}`} disabled={!laundry}>
          <Row gap={spacing.md}>
            {laundry ? <Monogram cover={laundry.cover} size={44} /> : <Avatar name={o.laundryName} />}
            <View style={{ flex: 1 }}>
              <T v="title">{o.laundryName}</T>
              <T v="small" c="textSecondary">
                {laundry ? `${laundry.neighborhood} · ${laundry.phone}` : 'No longer listed'}
              </T>
            </View>
            {laundry && <Icon name="chevron-forward" size={18} color="textTertiary" />}
          </Row>
        </Tap>
        <Divider />
        {(
          [
            ['arrow-up-circle-outline', 'Pickup', slotLabel(o.pickup)],
            ['arrow-down-circle-outline', 'Delivery', slotLabel(o.delivery)],
            ['location-outline', o.address.label, addressFull(o.address)],
          ] as [IconName, string, string][]
        ).map(([icon, label, value]) => (
          <Row key={label} gap={spacing.md} center={false}>
            <Ionicons name={icon} size={20} color={colors.textSecondary} style={{ marginTop: 2 }} />
            <View style={{ flex: 1 }}>
              <T v="caption" c="textTertiary">
                {label.toUpperCase()}
              </T>
              <T v="bodyMedium">{value}</T>
            </View>
          </Row>
        ))}
        <Divider />
        <View style={{ gap: spacing.sm }}>
          <T v="caption" c="textTertiary">
            CARE PREFERENCES
          </T>
          <Row gap={6} style={{ flexWrap: 'wrap' }}>
            {carePrefsSummary(o.carePrefs).map((s) => (
              <Badge key={s} label={s} />
            ))}
          </Row>
          {!!o.carePrefs.notes && (
            <T v="small" c="textSecondary">
              “{o.carePrefs.notes}”
            </T>
          )}
        </View>
      </Card>

      {/* Receipt */}
      <Card style={{ marginTop: spacing.md }}>
        <Row between style={{ marginBottom: spacing.sm }}>
          <T v="h3" accessibilityRole="header">
            {o.estimated ? 'Estimated receipt' : 'Receipt'}
          </T>
          <T v="caption" c="textTertiary">
            {o.paymentLabel}
          </T>
        </Row>
        {o.lines.map((l) => (
          <PriceRow key={l.itemId} label={`${qtyLabel(l.qty, l.unit)} · ${l.name}`} value={money(l.priceCents * l.qty)} />
        ))}
        <Divider style={{ marginVertical: spacing.sm }} />
        <PriceRow label="Subtotal" value={money(o.pricing.subtotalCents)} />
        {o.pricing.expressFeeCents > 0 && <PriceRow label="Express" value={money(o.pricing.expressFeeCents)} />}
        <PriceRow label="Pickup & delivery" value={o.pricing.deliveryFeeCents ? money(o.pricing.deliveryFeeCents) : 'Free'} />
        <PriceRow label="Service fee" value={money(o.pricing.serviceFeeCents)} />
        {o.pricing.discountCents > 0 && <PriceRow label={`Promo${o.promoCode ? ` ${o.promoCode}` : ''}`} value={`-${money(o.pricing.discountCents)}`} tone="success" />}
        {o.pricing.creditCents > 0 && <PriceRow label="Credit" value={`-${money(o.pricing.creditCents)}`} tone="success" />}
        <PriceRow label="Tax" value={money(o.pricing.taxCents)} />
        {o.pricing.tipCents > 0 && <PriceRow label="Driver tip" value={money(o.pricing.tipCents)} />}
        <Divider style={{ marginVertical: spacing.sm }} />
        <PriceRow label={o.estimated ? 'Estimated total' : (o.status === 'cancelled' || o.status === 'declined') && !(o.amountPaidCents ?? 0) ? 'Total (not charged)' : 'Total'} value={money(o.pricing.totalCents)} bold />
      </Card>

      {/* Actions */}
      <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
        {canReport && <Button label="Report an issue" variant="secondary" icon="flag-outline" size="md" onPress={() => setIssueOpen(true)} />}
        {canCancel(o.status) && <Button label="Cancel order" variant="danger" size="md" onPress={() => setCancelOpen(true)} />}
        {active && !canCancel(o.status) && (
          <T v="caption" c="textTertiary" center>
            This order can no longer be cancelled in the app because it is already under way. Need help? Contact {Brand.supportEmail}.
          </T>
        )}
        {o.status === 'delivered' && !claimOpen && !o.issue && (
          <T v="caption" c="textTertiary" center>
            The {Business.claimWindowDays}-day window for reporting issues on this order has closed.
          </T>
        )}
      </View>
      <Gap h={spacing.xxl} />

      <Sheet
        visible={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel this order?"
        subtitle="Cancelling is free until your driver is on the way. Any hold on your card is released."
        footer={
          <Button
            label="Cancel order"
            variant="danger"
            onPress={async () => {
              setCancelOpen(false);
              cancelOrder(o.id, reason);
              toast('Order cancelled');
            }}
          />
        }>
        <View style={{ gap: spacing.sm }}>
          {CANCEL_REASONS.map((r) => (
            <OptionCard key={r} title={r} selected={reason === r} onPress={() => setReason(r)} />
          ))}
        </View>
      </Sheet>

      <Sheet
        visible={issueOpen}
        onClose={() => setIssueOpen(false)}
        title="Report an issue"
        subtitle={`Covered by Garment Protection up to ${money(Business.damageCapCentsPerGarment)} per garment. Report within ${Business.claimWindowDays} days of delivery.`}
        footer={
          <Button
            label="Send report"
            onPress={async () => {
              if (issueText.trim().length < 10) return setIssueError('Please describe what happened in a sentence or two.');
              setIssueOpen(false);
              reportIssue(o.id, issueKind, issueText.trim());
              setIssueText('');
              await confirm({ title: 'Report received', message: `Thanks for telling us. Our care team will reply within one business day. Reference ${o.number}.`, confirmLabel: 'Done', cancelLabel: null, icon: 'checkmark-circle-outline' });
            }}
          />
        }>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {ISSUE_KINDS.map((k) => (
            <View key={k.key} style={{ width: '48%', flexGrow: 1 }}>
              <OptionCard title={k.key} icon={k.icon} selected={issueKind === k.key} onPress={() => setIssueKind(k.key)} right={<View />} />
            </View>
          ))}
        </View>
        <Gap />
        <Field label="What happened?" value={issueText} onChangeText={(v) => (setIssueText(v), setIssueError(''))} placeholder="Tell us which items were affected and how." multiline maxLength={600} error={issueError} />
      </Sheet>
    </Screen>
  );
}

/** How this order is paid and where the money stands, with the next step if one is needed. */
function PaymentPanel({ o }: { o: Order }) {
  const { colors } = useTheme();
  const sync = useApp((s) => s.sync);
  const [busy, setBusy] = useState(false);
  const [receipts, setReceipts] = useState<OrderPayment[]>([]);
  const status = o.paymentStatus ?? (o.paymentMode === 'cash' ? 'cash_due' : 'pending');
  const meta = PAYMENT_META[status];
  const held = o.amountHeldCents ?? 0;
  const paid = o.amountPaidCents ?? 0;
  const refunded = o.amountRefundedCents ?? 0;
  const balance = o.balanceDueCents ?? 0;
  const weighed = o.lines.some((l) => l.unit === 'lb');

  useEffect(() => {
    if (o.paymentMode !== 'stripe' || !cloudEnabled) return;
    let live = true;
    cloud.orderPayments(o.id).then(
      (rows) => live && setReceipts(rows.filter((r) => r.receiptUrl && r.capturedCents > 0)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [o.id, o.paymentMode, o.paymentStatus]);

  const pay = async () => {
    setBusy(true);
    try {
      const outcome = await startCheckout(o.id);
      if (outcome === 'redirected') return;
      await sync();
      setBusy(false);
      if (outcome === 'paid') toast('Payment received');
    } catch (e) {
      setBusy(false);
      toast((e as Error).message, 'error');
    }
  };

  const text = (() => {
    switch (status) {
      case 'pending':
        return `Your order is saved but not sent yet. Pay on the secure Stripe page to send it to ${o.laundryName}${o.paymentExpiresAt ? `. We keep it for you until ${clock(o.paymentExpiresAt)}` : ''}.`;
      case 'failed':
        return 'The payment did not go through. Try again, or use another card or wallet.';
      case 'authorized':
        return weighed && o.estimated
          ? `We are holding ${money(held)} on your ${o.paymentLabel}. After weigh-in you pay only the final amount and the rest is released.`
          : `We are holding ${money(held)} on your ${o.paymentLabel}. It is charged once ${o.laundryName} confirms.`;
      case 'paid':
        return `Paid ${money(paid)} with ${o.paymentLabel}.`;
      case 'balance_due':
        return `Your load weighed more than the estimate. ${money(balance)} is still to pay.`;
      case 'partially_refunded':
        return `Paid ${money(paid)} with ${o.paymentLabel}, after a ${money(refunded)} refund.`;
      case 'refunded':
        return `${money(refunded)} was refunded to your ${o.paymentLabel}. Refunds take 5 to 10 business days to show.`;
      case 'released':
        return 'The hold on your payment method was released. You were not charged.';
      case 'free':
        return 'Covered by your account credit.';
      case 'cash_due':
        return o.status === 'cancelled' || o.status === 'declined'
          ? 'Nothing to pay.'
          : `Pay ${o.estimated ? 'the final amount' : money(o.pricing.totalCents)} in cash when your laundry is delivered. Please have the exact amount ready.`;
      case 'cash_collected':
        return `Paid ${money(paid)} in cash.`;
      default:
        return o.paymentLabel;
    }
  })();

  const action =
    o.status === 'awaiting_payment' ? `Complete payment · ${money(o.pricing.totalCents)}` : status === 'balance_due' && balance > 0 ? `Pay ${money(balance)}` : null;

  return (
    <Card style={{ marginTop: spacing.md, gap: spacing.md, borderWidth: action ? 1.5 : 0, borderColor: action ? colors.primary : 'transparent' }}>
      <Row between>
        <Row gap={spacing.sm}>
          <Ionicons name={o.paymentMode === 'cash' ? 'cash-outline' : 'card-outline'} size={20} color={colors.primary} />
          <T v="h3" accessibilityRole="header">
            Payment
          </T>
        </Row>
        <Badge label={meta.label} tone={meta.tone} icon={meta.icon as IconName} />
      </Row>
      <T v="small" c="textSecondary">
        {text}
      </T>
      {o.dispute && (
        <Notice icon="alert-circle-outline" tone="warning" text="You disputed this payment with your bank. Our team will respond to your bank directly." />
      )}
      {action && <Button label={action} icon="lock-closed" loading={busy} onPress={pay} />}
      {receipts.map((r) => (
        <Tap key={r.id} onPress={() => r.receiptUrl && Linking.openURL(r.receiptUrl)} feedback={false} accessibilityRole="link" accessibilityLabel={`Stripe receipt for ${money(r.capturedCents)}`}>
          <Row gap={spacing.sm}>
            <Ionicons name="receipt-outline" size={16} color={colors.primary} />
            <T v="smallBold" c="primary" style={{ flex: 1 }}>
              Receipt · {money(r.capturedCents)}
              {r.methodLabel ? ` · ${r.methodLabel}` : ''}
            </T>
            <Ionicons name="open-outline" size={14} color={colors.primary} />
          </Row>
        </Tap>
      ))}
    </Card>
  );
}
