import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { OrderCard, StatTile, orderSummary } from '@/components/domain';
import { confirm, toast } from '@/components/overlays';
import { Avatar, Badge, Button, Card, EmptyState, IconButton, Notice, Row, Screen, SectionTitle, T, Tap, Toggle } from '@/components/ui';
import { dayName, greeting, isActive, money, slotLabel, timeAgo, toDateKey } from '@/lib/format';
import { partnerPayout } from '@/lib/pricing';
import type { Order } from '@/lib/types';
import { useApp, useCurrentUser, useLaundry, useUnreadCount } from '@/store';
import { radius, spacing, useTheme } from '@/theme';

const deliveredAt = (o: Order) => o.pilot?.completedAt ?? o.timeline.find((t) => t.status === 'delivered')?.at ?? o.createdAt;

function WeekChart({ orders }: { orders: Order[] }) {
  const { colors } = useTheme();
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i));
    const key = toDateKey(d);
    const cents = orders.filter((o) => o.status === 'delivered' && (!o.pilot || o.pilot.completedAt) && toDateKey(new Date(deliveredAt(o))) === key).reduce((s, o) => s + (o.pilot?.partnerCents ?? partnerPayout(o.pricing)), 0);
    return { key, label: dayName(d.getDay()), cents, today: i === 6 };
  });
  const max = Math.max(1, ...days.map((d) => d.cents));
  const total = days.reduce((s, d) => s + d.cents, 0);
  return (
    <Card onPress={() => router.push('/earnings')} accessibilityLabel={`Last 7 days payout ${money(total)}. Open earnings.`} style={{ gap: spacing.md }}>
      <Row between>
        <View>
          <T v="caption" c="textSecondary">
            Last 7 days
          </T>
          <T v="h1">{money(total)}</T>
        </View>
        <Badge label="Your payout" tone="primary" icon="cash-outline" />
      </Row>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, height: 96 }}>
        {days.map((d) => (
          <View key={d.key} style={{ flex: 1, alignItems: 'center', gap: 6, height: '100%', justifyContent: 'flex-end' }} accessible accessibilityLabel={`${d.label}, ${money(d.cents)}`}>
            <View style={{ width: '100%', flex: 1, justifyContent: 'flex-end' }}>
              <View style={{ height: `${Math.max(4, (d.cents / max) * 100)}%`, borderRadius: radius.sm, backgroundColor: d.today ? colors.primary : d.cents ? colors.primarySoft : colors.muted, borderWidth: d.today ? 0 : 1, borderColor: colors.border }} />
            </View>
            <T v="caption" c={d.today ? 'text' : 'textTertiary'}>
              {d.label}
            </T>
          </View>
        ))}
      </View>
    </Card>
  );
}

function RequestCard({ order }: { order: Order }) {
  const setStatus = useApp((s) => s.partnerSetStatus);
  const open = () => router.push({ pathname: '/job/[id]', params: { id: order.id } });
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
  return (
    <Card style={{ gap: spacing.md }}>
      <Tap onPress={open} scaleTo={0.99} feedback={false} accessibilityLabel={`Open order ${order.number} from ${order.customerName}`} style={{ gap: spacing.md }}>
        <Row gap={spacing.md}>
          <Avatar name={order.customerName} />
          <View style={{ flex: 1 }}>
            <T v="title" numberOfLines={1}>
              {order.customerName}
            </T>
            <T v="small" c="textSecondary">
              {order.number} · {timeAgo(order.createdAt)}
            </T>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <T v="price">
              {order.estimated ? '~' : ''}
              {money(partnerPayout(order.pricing))}
            </T>
            <T v="caption" c="textTertiary">
              your payout
            </T>
          </View>
        </Row>
        <T v="small" c="textSecondary" numberOfLines={2}>
          {orderSummary(order)}
        </T>
        <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
          <Badge label={`Pickup ${slotLabel(order.pickup)}`} tone="neutral" icon="calendar-outline" />
          {order.speed === 'express' && <Badge label="Express" tone="warning" icon="flash" />}
        </Row>
      </Tap>
      <Row gap={spacing.sm}>
        <Button label="Decline" variant="secondary" size="md" onPress={decline} style={{ flex: 1 }} accessibilityLabel={`Decline order ${order.number}`} />
        <Button
          label="Accept"
          icon="checkmark"
          size="md"
          style={{ flex: 1.4 }}
          accessibilityLabel={`Accept order ${order.number}`}
          onPress={() => {
            setStatus(order.id, 'confirmed');
            toast(`Accepted ${order.number}`);
          }}
        />
      </Row>
    </Card>
  );
}

export default function Dashboard() {
  const { colors } = useTheme();
  const user = useCurrentUser();
  const laundry = useLaundry(user?.laundryId);
  const allOrders = useApp((s) => s.orders);
  const updateLaundry = useApp((s) => s.updateLaundry);
  const unread = useUnreadCount();

  if (!user || !laundry) {
    return (
      <Screen>
        <EmptyState icon="storefront-outline" title="No laundry on this account" body="We could not find a laundry linked to this account. Sign out and register your laundry to start taking orders." />
      </Screen>
    );
  }

  const orders = allOrders.filter((o) => o.laundryId === laundry.id);
  const requests = orders.filter((o) => o.status === 'placed').sort((a, b) => a.createdAt - b.createdAt);
  const working = orders.filter((o) => isActive(o.status) && o.status !== 'placed' && o.status !== 'ready').sort((a, b) => a.createdAt - b.createdAt);
  const ready = orders.filter((o) => o.status === 'ready');
  const todayKey = toDateKey(new Date());
  const doneToday = orders.filter((o) => o.status === 'delivered' && (!o.pilot || o.pilot.completedAt) && toDateKey(new Date(deliveredAt(o))) === todayKey);
  const todayPayout = doneToday.reduce((s, o) => s + (o.pilot?.partnerCents ?? partnerPayout(o.pricing)), 0);
  const open = laundry.acceptingOrders;

  return (
    <Screen>
      <Row between style={{ marginTop: spacing.sm }}>
        <View style={{ flex: 1, paddingRight: spacing.md }}>
          <T v="small" c="textSecondary">
            {greeting()}, {user.name.split(' ')[0]}
          </T>
          <T v="display" numberOfLines={1} accessibilityRole="header">
            {laundry.name}
          </T>
        </View>
        <IconButton name="notifications-outline" label={unread ? `Notifications, ${unread} unread` : 'Notifications'} badge={unread} onPress={() => router.push('/notifications')} />
      </Row>

      <Card style={[{ marginTop: spacing.xl }, open ? null : { borderColor: colors.warning, borderWidth: 1.5 }]}>
        <Row gap={spacing.md}>
          <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: open ? colors.successSoft : colors.warningSoft, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: open ? colors.success : colors.warning }} />
          </View>
          <View style={{ flex: 1 }}>
            <T v="title">{open ? 'Accepting new orders' : 'New orders paused'}</T>
            <T v="small" c="textSecondary">
              {open ? 'Customers nearby can book you right now.' : 'You are hidden from new bookings. Current orders are not affected.'}
            </T>
          </View>
          <Toggle
            value={open}
            label="Accepting new orders"
            onChange={(v) => {
              updateLaundry(laundry.id, { acceptingOrders: v });
              toast(v ? 'You are open for new orders' : 'New orders paused', v ? 'success' : 'info');
            }}
          />
        </Row>
      </Card>

      <Row gap={spacing.md} style={{ marginTop: spacing.md }} center={false}>
        <StatTile label="New requests" value={String(requests.length)} icon="mail-unread-outline" tone="warning" />
        <StatTile label="In progress" value={String(working.length)} icon="water-outline" tone="info" />
      </Row>
      <Row gap={spacing.md} style={{ marginTop: spacing.md }} center={false}>
        <StatTile label="Ready for delivery" value={String(ready.length)} icon="sparkles-outline" tone="success" />
        <StatTile label="Today's payout" value={money(todayPayout)} icon="cash-outline" tone="primary" sub={`${doneToday.length} completed`} />
      </Row>

      <SectionTitle title="Needs your attention" action={requests.length ? 'All orders' : undefined} onAction={() => router.push('/jobs')} />
      {requests.length ? (
        <View style={{ gap: spacing.md }}>
          {requests.map((o) => (
            <RequestCard key={o.id} order={o} />
          ))}
        </View>
      ) : (
        <Notice icon="checkmark-done-outline" tone="success" title="You are all caught up" text={open ? 'New order requests will appear here the moment a customer books.' : 'Turn on accepting orders to start receiving requests again.'} />
      )}

      {ready.length > 0 && (
        <>
          <SectionTitle title="Ready to go out" />
          <View style={{ gap: spacing.md }}>
            {ready.map((o) => (
              <OrderCard key={o.id} order={o} partner />
            ))}
          </View>
        </>
      )}

      <SectionTitle title="In progress" />
      {working.length ? (
        <View style={{ gap: spacing.md }}>
          {working.map((o) => (
            <OrderCard key={o.id} order={o} partner />
          ))}
        </View>
      ) : (
        <Card>
          <T c="textSecondary" center>
            Nothing in the wash right now. Accepted orders show up here until they are delivered.
          </T>
        </Card>
      )}

      <SectionTitle title="This week" action="Earnings" onAction={() => router.push('/earnings')} />
      <WeekChart orders={orders} />
    </Screen>
  );
}
