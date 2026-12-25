import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Linking, View } from 'react-native';

import { PilotPanel } from '@/components/PilotPanel';
import { StatusBadge } from '@/components/domain';
import { confirm, toast } from '@/components/overlays';
import { Avatar, Badge, Button, Card, Divider, EmptyState, Field, Header, Icon, IconButton, IconName, Notice, PriceRow, Row, Screen, SectionTitle, T } from '@/components/ui';
import { cloud, friendlyError } from '@/lib/cloud';
import { Business } from '@/config/brand';
import { STATUS_FLOW, STATUS_META, pilotLabel, addressLine, clock, digits, isActive, money, perUnit, qtyLabel, shortDate, slotLabel, timeAgo } from '@/lib/format';
import { partnerPayout } from '@/lib/pricing';
import type { CarePreferences, Order, OrderStatus } from '@/lib/types';
import { PARTNER_NEXT, useApp, useCurrentUser, useOrder } from '@/store';
import { radius, spacing, useTheme } from '@/theme';

const carePills = (p: CarePreferences): { icon: IconName; label: string }[] => [
  { icon: 'flask-outline', label: { standard: 'Standard detergent', hypoallergenic: 'Hypoallergenic detergent', scent_free: 'Scent-free detergent', eco: 'Plant-based detergent' }[p.detergent] },
  { icon: 'thermometer-outline', label: { cold: 'Cold wash', warm: 'Warm wash', hot: 'Hot wash' }[p.waterTemp] },
  { icon: 'sunny-outline', label: { low: 'Low heat dry', medium: 'Medium heat dry', high: 'High heat dry' }[p.dryHeat] },
  { icon: 'leaf-outline', label: p.softener ? 'Fabric softener' : 'No softener' },
  { icon: p.finish === 'hang' ? 'shirt-outline' : 'layers-outline', label: p.finish === 'hang' ? 'Return on hangers' : 'Fold everything' },
  ...(p.starch !== 'none' ? [{ icon: 'sparkles-outline' as IconName, label: p.starch === 'light' ? 'Light starch' : 'Heavy starch' }] : []),
];

function Pill({ icon, label }: { icon: IconName; label: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: colors.muted }}>
      <Icon name={icon} size={15} color="textSecondary" />
      <T v="smallMedium">{label}</T>
    </View>
  );
}

function InfoLine({ icon, label, value, sub }: { icon: IconName; label: string; value: string; sub?: string }) {
  const { colors } = useTheme();
  return (
    <Row gap={spacing.md} center={false} style={{ paddingVertical: spacing.sm }}>
      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: colors.muted, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={18} />
      </View>
      <View style={{ flex: 1 }}>
        <T v="caption" c="textSecondary">
          {label}
        </T>
        <T v="bodyMedium">{value}</T>
        {!!sub && (
          <T v="small" c="textSecondary">
            {sub}
          </T>
        )}
      </View>
    </Row>
  );
}

/** Same shape as the customer timeline, with captions written for the laundry. */
function PartnerTimeline({ order }: { order: Order }) {
  const { colors } = useTheme();
  const ended = order.status === 'cancelled' || order.status === 'declined';
  const steps: OrderStatus[] = ended ? order.timeline.map((t) => t.status) : STATUS_FLOW;
  const reached = (s: OrderStatus) => order.timeline.find((t) => t.status === s);
  return (
    <View>
      {steps.map((s, i) => {
        const hit = reached(s);
        const current = s === order.status;
        const m = STATUS_META[s];
        const bad = s === 'cancelled' || s === 'declined';
        const when = hit ? `${shortDate(hit.at)}, ${clock(hit.at)}` : '';
        return (
          <View key={`${s}-${i}`} style={{ flexDirection: 'row', gap: spacing.md, minHeight: 50 }} accessible accessibilityLabel={hit ? `${m.label}, ${when}` : `${m.label}, pending`}>
            <View style={{ alignItems: 'center', width: 28 }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: hit ? (bad ? colors.danger : colors.primary) : 'transparent', borderWidth: hit ? 0 : 2, borderColor: colors.mutedStrong, alignItems: 'center', justifyContent: 'center' }}>
                {hit && <Icon name={bad ? 'close' : current && s !== 'delivered' ? m.icon : 'checkmark'} size={15} color={bad ? '#FFFFFF' : 'onPrimary'} />}
              </View>
              {i < steps.length - 1 && <View style={{ flex: 1, width: 2, backgroundColor: reached(steps[i + 1]) ? colors.primary : colors.mutedStrong, marginVertical: 2 }} />}
            </View>
            <View style={{ flex: 1, paddingBottom: spacing.md }}>
              <Row between>
                <T v={current ? 'bodyBold' : 'bodyMedium'} c={hit ? 'text' : 'textTertiary'}>
                  {m.label}
                </T>
                {hit && (
                  <T v="caption" c="textTertiary">
                    {when}
                  </T>
                )}
              </Row>
              {current && (
                <T v="small" c="textSecondary">
                  {pilotLabel(order) ?? m.partner}
                </T>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export default function Job() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useCurrentUser();
  const order = useOrder(id);
  const setStatus = useApp((s) => s.partnerSetStatus);
  const setOrderWeight = useApp((s) => s.setOrderWeight);
  const sync = useApp((s) => s.sync);
  const [saving, setSaving] = useState(false);
  const [weight, setWeight] = useState('');
  const [weightError, setWeightError] = useState('');

  if (!order || !user || order.laundryId !== user.laundryId) {
    return (
      <Screen header={<Header title="Order" />}>
        <EmptyState icon="document-outline" title="Order not found" body="This order is no longer available, or it belongs to a different laundry." action="Back to orders" onAction={() => router.replace('/jobs')} />
      </Screen>
    );
  }

  const active = isActive(order.status);
  const next = PARTNER_NEXT[order.status];
  const lbLines = order.lines.filter((l) => l.unit === 'lb');
  const estLb = Math.round(lbLines.reduce((s, l) => s + l.qty, 0) * 10) / 10;
  const hasLb = lbLines.length > 0;
  const needsWeight = hasLb && order.estimated;
  const manual = order.pilot && (['confirmed', 'driver_to_pickup', 'ready', 'out_for_delivery'].includes(order.status)
    || (order.status === 'picked_up' && (!order.pilot.receivedAt || needsWeight)));
  const canWeigh = (!order.pilot || (order.pilot.receivedAt && !order.pilot.proposal)) && needsWeight && active && STATUS_FLOW.indexOf(order.status) >= STATUS_FLOW.indexOf('picked_up');
  const p = order.pricing;
  const gross = p.subtotalCents + p.expressFeeCents;
  const payout = order.pilot?.partnerCents ?? partnerPayout(p);
  const commission = gross - payout;
  const rate = Math.round(Business.partnerCommissionRate * 100);

  const saveWeight = async () => {
    if (saving) return false;
    const n = Number(weight.replace(',', '.'));
    if (!weight.trim() || !Number.isFinite(n) || n < 0.1 || n > 300) {
      setWeightError('Enter the weight from your scale, between 0.1 and 300 lb.');
      return false;
    }
    const rounded = Math.round(n * 10) / 10;
    if (order.pilot) {
      setSaving(true);
      try {
        await cloud.setOrderWeight(order.id, rounded);
        await sync();
      } catch (e) {
        setWeightError(friendlyError(e));
        return false;
      } finally {
        setSaving(false);
      }
    } else setOrderWeight(order.id, rounded);
    setWeight('');
    setWeightError('');
    toast(`Weight saved: ${rounded} lb. Customer notified.`);
    return true;
  };

  const cashDue = order.paymentMode === 'cash' && order.paymentStatus !== 'cash_collected';

  const advance = async () => {
    if (!next) return;
    if (next.status === 'delivered' && cashDue) {
      const yes = await confirm({
        title: `Collect ${money(order.pricing.totalCents)} in cash`,
        message: `This is a cash order. Confirm the driver received ${money(order.pricing.totalCents)} from ${order.customerName} before marking it delivered.`,
        confirmLabel: 'Cash received, mark delivered',
        cancelLabel: 'Not yet',
        icon: 'cash-outline',
      });
      if (!yes) return;
    }
    if (next.status === 'processing' && needsWeight) {
      if (!weight.trim()) {
        setWeightError('Weigh the load and enter the weight before you start cleaning.');
        toast('Enter the weight first', 'error');
        return;
      }
      if (!(await saveWeight())) return;
    }
    setStatus(order.id, next.status);
    toast(next.status === 'confirmed' ? `Accepted ${order.number}` : STATUS_META[next.status].partner);
  };

  const decline = async () => {
    const yes = await confirm({
      title: 'Decline this order?',
      message: `${order.customerName} will be told you could not take order ${order.number}. They will not be charged.`,
      confirmLabel: 'Decline order',
      cancelLabel: 'Keep it',
      destructive: true,
      icon: 'close-circle-outline',
    });
    if (!yes) return;
    setStatus(order.id, 'declined');
    toast('Order declined', 'info');
  };

  const call = () => Linking.openURL(`tel:${digits(order.customerPhone)}`).catch(() => toast('Calling is not available on this device', 'error'));

  return (
    <Screen
      keyboard
      header={<Header title={`Order ${order.number}`} subtitle={`Placed ${shortDate(order.createdAt)} at ${clock(order.createdAt)}`} />}
      footer={
        active && next && !manual ? (
          order.status === 'placed' ? (
            <Row gap={spacing.sm}>
              <Button label="Decline" variant="danger" onPress={decline} style={{ flex: 1 }} />
              <Button label={next.label} icon="checkmark" onPress={advance} style={{ flex: 1.6 }} />
            </Row>
          ) : (
            <Button label={next.label} iconRight="arrow-forward" onPress={advance} />
          )
        ) : undefined
      }>
      <Row gap={spacing.sm} style={{ flexWrap: 'wrap', marginTop: spacing.xs }}>
        <StatusBadge order={order} status={order.status} partner />
        {order.speed === 'express' && <Badge label="Express" tone="warning" icon="flash" />}
        <T v="caption" c="textSecondary">
          Updated {timeAgo(order.timeline[order.timeline.length - 1]?.at ?? order.createdAt)}
        </T>
      </Row>

      <PilotPanel order={order} role="partner" />
      {order.paymentMode === 'cash' && order.status !== 'cancelled' && order.status !== 'declined' && (
        <View style={{ marginTop: spacing.md }}>
          <Notice
            tone={cashDue ? 'warning' : 'success'}
            icon="cash-outline"
            title={cashDue ? 'Cash on delivery' : 'Paid in cash'}
            text={
              cashDue
                ? `Collect ${order.estimated ? 'the final amount (set when you weigh the load)' : money(order.pricing.totalCents)} from the customer at delivery. Crisply's share of cash orders is settled with your payouts.`
                : `${money(order.amountPaidCents ?? order.pricing.totalCents)} was collected in cash at delivery.`
            }
          />
        </View>
      )}
      {order.paymentMode === 'stripe' && order.status !== 'cancelled' && order.status !== 'declined' && (
        <View style={{ marginTop: spacing.md }}>
          <Notice
            tone={order.paymentStatus === 'balance_due' ? 'warning' : 'success'}
            icon="card-outline"
            title={order.paymentStatus === 'paid' || order.paymentStatus === 'partially_refunded' ? 'Paid online' : order.paymentStatus === 'balance_due' ? 'Paid online, balance due' : 'Payment held online'}
            text={
              order.paymentStatus === 'balance_due'
                ? `The customer still owes ${money(order.balanceDueCents ?? 0)} after weigh-in. We have asked them to pay; carry on as normal.`
                : order.paymentStatus === 'paid' || order.paymentStatus === 'partially_refunded'
                  ? `${money(order.amountPaidCents ?? 0)} collected by card or wallet. Nothing to collect at the door.`
                  : `A hold of ${money(order.amountHeldCents ?? 0)} is on the customer's ${order.paymentLabel}. It is charged automatically ${hasLb ? 'after weigh-in and any required approval' : 'when you accept the order'}. Nothing to collect at the door.`
            }
          />
        </View>
      )}
      {order.status === 'cancelled' && <View style={{ marginTop: spacing.md }}><Notice tone="danger" icon="close-circle-outline" title="Cancelled by the customer" text={order.cancelReason ? `Reason: ${order.cancelReason}` : 'No reason was given.'} /></View>}
      {order.issue && (
        <View style={{ marginTop: spacing.md }}>
          <Notice tone="warning" icon="alert-circle-outline" title={`Issue reported: ${order.issue.kind}`} text={`${order.issue.details || 'No details were added.'} Reported ${timeAgo(order.issue.at)}. Our care team will contact you if we need anything.`} />
        </View>
      )}

      <Card style={{ marginTop: spacing.lg }}>
        <Row gap={spacing.md}>
          <Avatar name={order.customerName} size={48} />
          <View style={{ flex: 1 }}>
            <T v="h3" numberOfLines={1}>
              {order.customerName}
            </T>
            <T v="small" c="textSecondary">
              {order.customerPhone || 'Phone number removed'}
            </T>
          </View>
          {!!order.customerPhone && <IconButton name="call-outline" label={`Call ${order.customerName}`} tone="muted" onPress={call} />}
        </Row>
        <Divider style={{ marginVertical: spacing.md }} />
        <InfoLine icon="arrow-up-circle-outline" label="Pickup" value={slotLabel(order.pickup)} />
        <InfoLine icon="arrow-down-circle-outline" label="Delivery" value={slotLabel(order.delivery)} sub={order.speed === 'express' ? 'Express turnaround' : undefined} />
        <InfoLine icon="location-outline" label="Address" value={addressLine(order.address)} sub={`${order.address.city}, ${order.address.state} ${order.address.zip}`} />
        {!!order.address.instructions && <InfoLine icon="chatbubble-ellipses-outline" label="Driver instructions" value={order.address.instructions} />}
      </Card>

      <SectionTitle title="Items" />
      <Card>
        {order.lines.map((l, i) => (
          <View key={l.itemId}>
            {i > 0 && <Divider style={{ marginVertical: spacing.sm }} />}
            <Row between center={false} gap={spacing.md}>
              <View style={{ flex: 1 }}>
                <T v="bodyMedium">{l.name}</T>
                <T v="small" c="textSecondary">
                  {l.unit === 'lb' && order.estimated ? 'About ' : ''}
                  {qtyLabel(l.qty, l.unit)} at {perUnit(l.priceCents, l.unit)}
                </T>
              </View>
              <T v="bodyBold">
                {l.unit === 'lb' && order.estimated ? '~' : ''}
                {money(Math.round(l.priceCents * l.qty))}
              </T>
            </Row>
          </View>
        ))}
      </Card>

      {hasLb && !order.pilot?.proposal && (
        <>
          <SectionTitle title="Weigh-in" />
          {!order.estimated && order.actualWeightLb !== undefined ? (
            <Notice tone="success" icon="scale-outline" title={`Weighed at ${order.actualWeightLb} lb`} text="The customer was sent the final weight and total. Prices above reflect the weighed load." />
          ) : canWeigh ? (
            <Card style={{ gap: spacing.md }}>
              <T c="textSecondary">
                The customer estimated about {estLb} lb. Weigh the load on your scale and enter the real weight. They are only charged for what it weighs.
              </T>
              <Field
                label="Actual weight (lb)"
                icon="scale-outline"
                value={weight}
                onChangeText={(t) => (setWeight(t.replace(/[^0-9.,]/g, '')), setWeightError(''))}
                keyboardType="decimal-pad"
                placeholder={String(estLb)}
                error={weightError}
                returnKeyType="done"
                onSubmitEditing={saveWeight}
              />
              <Button label="Save weight" loading={saving} variant="secondary" size="md" icon="checkmark" onPress={saveWeight} />
            </Card>
          ) : (
            <Notice icon="scale-outline" title={`Customer estimate: about ${estLb} lb`} text={active ? 'You will weigh this load once it has been picked up. The price updates to match your scale.' : 'This order was closed before the load was weighed.'} />
          )}
        </>
      )}

      {!!order.pilot?.rules && <Notice title="Service rules at booking" text={order.pilot.rules} />}
      <SectionTitle title="Care instructions" />
      <Card style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {carePills(order.carePrefs).map((c) => (
            <Pill key={c.label} icon={c.icon} label={c.label} />
          ))}
        </View>
        {!!order.carePrefs.notes.trim() && <Notice tone="primary" icon="create-outline" title="Note from the customer" text={order.carePrefs.notes.trim()} />}
      </Card>

      <SectionTitle title="Your payout" />
      <Card>
        <PriceRow label="Cleaning subtotal" value={`${order.estimated ? '~' : ''}${money(p.subtotalCents)}`} />
        {p.expressFeeCents > 0 && <PriceRow label="Express fee" value={money(p.expressFeeCents)} />}
        <PriceRow label={`Platform commission (${rate}%)`} value={money(-commission)} />
        <Divider style={{ marginVertical: spacing.sm }} />
        <PriceRow label={order.estimated ? 'Estimated payout' : 'Your payout'} value={`${order.estimated ? '~' : ''}${money(payout)}`} bold tone="primary" hint={order.status === 'delivered' ? (order.pilot && !order.pilot.completedAt ? 'Waiting for customer receipt confirmation.' : 'Included in your weekly payout estimate.') : order.status === 'cancelled' || order.status === 'declined' ? 'No payout: this order was not completed.' : 'Paid out after the order is delivered.'} />
        <Divider style={{ marginVertical: spacing.sm }} />
        <PriceRow label="Customer tip" value={money(p.tipCents)} hint="100% to driver. Not part of your payout." />
        <PriceRow label="Customer total" value={`${order.estimated ? '~' : ''}${money(p.totalCents)}`} />
      </Card>

      <SectionTitle title="Activity" />
      <Card>
        <PartnerTimeline order={order} />
      </Card>
    </Screen>
  );
}
