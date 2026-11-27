import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Linking, View } from 'react-native';

import { AdminState, KV } from '@/components/admin-ui';
import { carePrefsSummary } from '@/components/CarePrefsEditor';
import { StatusBadge, Timeline } from '@/components/domain';
import { Sheet, confirm, toast } from '@/components/overlays';
import { Badge, Button, Card, Chip, Divider, EmptyState, Field, Gap, Header, Notice, PriceRow, Row, Screen, SectionTitle, T, Tap } from '@/components/ui';
import { admin, runAdmin, useAdminQuery } from '@/lib/admin';
import { STATUS_META, addressFull, fullDate, clock, isActive, money, qtyLabel, slotLabel, timeAgo } from '@/lib/format';
import { spacing } from '@/theme';

const CREDITS = [0, 500, 1000, 2000];

export default function AdminOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, refresh } = useAdminQuery(admin.orders);
  const order = data?.find((o) => o.id === id);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [resolveOpen, setResolveOpen] = useState(false);
  const [note, setNote] = useState('');
  const [credit, setCredit] = useState(0);
  const [custom, setCustom] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  if (!data || !order)
    return (
      <Screen header={<Header title="Order" />}>
        {!data ? <AdminState loading={loading} error={error} onRetry={refresh} /> : <EmptyState icon="receipt-outline" title="Order not found" body="It may have been removed." />}
      </Screen>
    );

  const p = order.pricing;
  const platform = p.serviceFeeCents + Math.round((p.subtotalCents + p.expressFeeCents) * 0.15);
  const issueOpen = !!order.issue && !order.issue.resolved;
  const creditCents = custom ? Math.round(Number(custom) * 100) : credit;

  const doCancel = async () => {
    const yes = await confirm({ title: `Cancel ${order.number}?`, message: 'The customer and the laundry are notified, and any credit used is returned. This cannot be undone.', confirmLabel: 'Cancel order', destructive: true, icon: 'close-circle-outline' });
    if (!yes) return;
    setBusy(true);
    const err = await runAdmin(() => admin.cancelOrder(order.id, reason));
    setBusy(false);
    if (err) return toast(err, 'error');
    setCancelOpen(false);
    toast('Order cancelled and customer notified');
    void refresh();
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
    <Screen header={<Header title={`Order ${order.number}`} subtitle={`${fullDate(order.createdAt)} at ${clock(order.createdAt)}`} />}>
      <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
        <StatusBadge status={order.status} />
        {order.speed === 'express' && <Badge label="Express" tone="warning" icon="flash" />}
        {order.simulated && <Badge label="Demo laundry" />}
        {issueOpen && <Badge label="Open issue" tone="danger" icon="alert-circle" />}
      </Row>
      <T v="display" style={{ marginTop: spacing.sm }}>
        {money(p.totalCents)}
      </T>
      <T c="textSecondary">
        {STATUS_META[order.status].label} · updated {timeAgo(order.timeline[order.timeline.length - 1]?.at ?? order.createdAt)}
        {order.cancelReason ? ` · ${order.cancelReason}` : ''}
      </T>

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
        <KV label="Driver" value={`${order.driver.name} · ${order.driver.vehicle}`} />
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
        <PriceRow label="Laundry payout" value={money(Math.round((p.subtotalCents + p.expressFeeCents) * 0.85))} />
        <T v="caption" c="textTertiary" style={{ marginTop: spacing.sm }}>
          Paid with {order.paymentLabel}
        </T>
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
    </Screen>
  );
}
