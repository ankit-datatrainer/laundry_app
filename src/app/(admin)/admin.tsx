import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AdminState, MiniStat, dollars } from '@/components/admin-ui';
import { StatTile } from '@/components/domain';
import { Badge, Card, IconName, Row, SectionTitle, T, Tap } from '@/components/ui';
import { AdminPaymentSettings, admin, useAdminQuery } from '@/lib/admin';
import { STATUS_FLOW, STATUS_META, fromDateKey, greeting, money } from '@/lib/format';
import type { OrderStatus } from '@/lib/types';
import { useCurrentUser } from '@/store';
import { radius, spacing, useTheme } from '@/theme';

type Attention = { icon: IconName; label: string; count: number; tone: 'danger' | 'warning' | 'info'; go: () => void };

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// New screen: the typed route list (.expo/types) only learns about it the next time `expo start` runs.
const PAYMENTS_HREF = '/admin-payments' as string as Href;

/** Compact summary of Admin > Payments. */
function PaymentsCard({ p }: { p: AdminPaymentSettings }) {
  const { colors } = useTheme();
  const mode = !p.connected
    ? { label: 'Not connected', tone: 'neutral' as const }
    : p.mode === 'live'
      ? { label: 'Live', tone: 'success' as const }
      : { label: 'Test mode', tone: 'warning' as const };
  const figures = [
    { label: 'Held now', value: dollars(p.stats.heldCents), alert: false },
    { label: 'Collected, 30 days', value: dollars(p.stats.collected30dCents), alert: false },
    { label: 'Balance due', value: String(p.stats.balanceDue), alert: p.stats.balanceDue > 0 },
    { label: 'Disputes', value: String(p.stats.disputes), alert: p.stats.disputes > 0 },
  ];
  return (
    <Card
      onPress={() => router.push(PAYMENTS_HREF)}
      accessibilityLabel={`Payments, ${mode.label}. ${figures.map((f) => `${f.label}: ${f.value}`).join('. ')}`}
      style={{ marginTop: spacing.md, gap: spacing.md }}>
      <Row gap={spacing.md}>
        <View style={{ width: 34, height: 34, borderRadius: radius.md, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="card-outline" size={18} color={colors.onPrimarySoft} />
        </View>
        <T v="title" style={{ flex: 1 }}>
          Payments
        </T>
        <Badge label={mode.label} tone={mode.tone} />
        <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
      </Row>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm }}>
        {figures.map((f) => (
          <View key={f.label} style={{ width: '50%' }}>
            <T v="caption" c="textSecondary" numberOfLines={1}>
              {f.label}
            </T>
            <T v="bodyBold" c={f.alert ? 'danger' : 'text'} numberOfLines={1}>
              {f.value}
            </T>
          </View>
        ))}
      </View>
    </Card>
  );
}

export default function AdminOverview() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const me = useCurrentUser();
  const { data: s, error, loading, refresh } = useAdminQuery(admin.stats);
  // null until supabase/payments.sql is installed: the card stays hidden.
  const payments = useAdminQuery(admin.paymentSettings);
  const [day, setDay] = useState<number | null>(null);
  const reload = () => {
    void refresh();
    void payments.refresh();
  };

  const items: Attention[] = s
    ? [
        { icon: 'alert-circle-outline', label: 'Open issue reports', count: s.openIssues, tone: 'danger', go: () => router.push({ pathname: '/admin-orders', params: { filter: 'issues' } }) },
        { icon: 'flag-outline', label: 'Reported reviews', count: s.openReports, tone: 'warning', go: () => router.push('/admin-moderation') },
        { icon: 'shield-checkmark-outline', label: 'Laundries to verify', count: s.laundriesUnverified, tone: 'info', go: () => router.push({ pathname: '/admin-laundries', params: { filter: 'unverified' } }) },
        { icon: 'ban-outline', label: 'Suspended accounts', count: s.suspendedUsers, tone: 'warning', go: () => router.push({ pathname: '/admin-users', params: { filter: 'suspended' } }) },
      ]
    : [];
  const attention = items.filter((a) => a.count > 0);

  const maxOrders = Math.max(1, ...(s?.daily.map((d) => d.orders) ?? [1]));
  const selected = day !== null && s ? s.daily[day] : undefined;
  const pipeline = STATUS_FLOW.filter((st) => st !== 'delivered').map((st) => ({ st, n: s?.byStatus[st] ?? 0 }));
  const maxPipe = Math.max(1, ...pipeline.map((p) => p.n));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + spacing.md, paddingHorizontal: spacing.xl, paddingBottom: spacing.huge }}
        refreshControl={<RefreshControl refreshing={loading && !!s} onRefresh={reload} tintColor={colors.text} />}
        showsVerticalScrollIndicator={false}>
        <Row between>
          <View style={{ flex: 1 }}>
            <T v="small" c="textSecondary">
              {greeting()}, {me?.name.split(' ')[0] || 'admin'}
            </T>
            <T v="display" accessibilityRole="header">
              Super admin
            </T>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.successSoft, paddingHorizontal: 10, height: 30, borderRadius: radius.pill }} accessible accessibilityLabel="Live data">
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success }} />
            <T v="smallBold" c="success">
              Live
            </T>
          </View>
        </Row>

        {!s ? (
          <AdminState loading={loading} error={error} onRetry={refresh} />
        ) : (
          <>
            {!!error && <AdminState loading={false} error={error} onRetry={refresh} />}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.xl }}>
              <View style={{ width: '47%', flexGrow: 1 }}>
                <StatTile label="Gross order value" value={dollars(s.gmvCents)} icon="cash-outline" tone="primary" sub={`${s.ordersDelivered} delivered`} />
              </View>
              <View style={{ width: '47%', flexGrow: 1 }}>
                <StatTile label="Platform revenue" value={dollars(s.revenueCents)} icon="trending-up-outline" tone="success" sub="Service fees + 15% commission" />
              </View>
              <View style={{ width: '47%', flexGrow: 1 }}>
                <StatTile label="Orders today" value={String(s.ordersToday)} icon="receipt-outline" tone="info" sub={`${s.ordersTotal} all time`} />
              </View>
              <View style={{ width: '47%', flexGrow: 1 }}>
                <StatTile label="Active orders" value={String(s.ordersActive)} icon="bicycle-outline" tone="warning" sub={`${s.ordersCancelled} cancelled or declined`} />
              </View>
              <View style={{ width: '47%', flexGrow: 1 }}>
                <StatTile label="Customers" value={String(s.customers)} icon="people-outline" tone="primary" sub={`${s.newUsers7d} new accounts this week`} />
              </View>
              <View style={{ width: '47%', flexGrow: 1 }}>
                <StatTile label="Laundries live" value={`${s.laundriesLive}/${s.laundries}`} icon="storefront-outline" tone="info" sub={`${s.partners} partner accounts`} />
              </View>
            </View>
            {!!payments.data && <PaymentsCard p={payments.data} />}

            <SectionTitle title="Needs attention" />
            {attention.length === 0 ? (
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.successSoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="checkmark-done" size={20} color={colors.success} />
                </View>
                <View style={{ flex: 1 }}>
                  <T v="title">All clear</T>
                  <T v="small" c="textSecondary">
                    No open issues, reports or laundries waiting for review.
                  </T>
                </View>
              </Card>
            ) : (
              <Card padded={false}>
                {attention.map((a, i) => (
                  <Pressable
                    key={a.label}
                    onPress={a.go}
                    accessibilityRole="button"
                    accessibilityLabel={`${a.label}: ${a.count}`}
                    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.lg, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border, opacity: pressed ? 0.6 : 1 })}>
                    <Ionicons name={a.icon} size={20} color={colors.text} />
                    <T v="title" style={{ flex: 1 }}>
                      {a.label}
                    </T>
                    <Badge label={String(a.count)} tone={a.tone} />
                    <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                  </Pressable>
                ))}
              </Card>
            )}

            <SectionTitle title="Orders, last 14 days" />
            <Card>
              <Row between>
                <View>
                  <T v="caption" c="textSecondary">
                    {selected ? DAYS[fromDateKey(selected.date).getDay()] + ' ' + selected.date.slice(5).replace('-', '/') : '14-day total'}
                  </T>
                  <T v="h1">{selected ? `${selected.orders} orders` : `${s.daily.reduce((a, d) => a + d.orders, 0)} orders`}</T>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <T v="caption" c="textSecondary">
                    Delivered value
                  </T>
                  <T v="h3">{money(selected ? selected.gmvCents : s.daily.reduce((a, d) => a + d.gmvCents, 0))}</T>
                </View>
              </Row>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 120, marginTop: spacing.lg }}>
                {s.daily.map((d, i) => {
                  const on = day === i;
                  return (
                    <Tap
                      key={d.date}
                      onPress={() => setDay(on ? null : i)}
                      feedback="select"
                      scaleTo={0.94}
                      accessibilityLabel={`${d.date}: ${d.orders} orders`}
                      style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}>
                      <View
                        style={{
                          height: `${Math.max(4, (d.orders / maxOrders) * 100)}%`,
                          borderRadius: 5,
                          backgroundColor: on ? colors.orange : i === s.daily.length - 1 ? colors.ink : colors.sky,
                          opacity: day === null || on ? 1 : 0.45,
                        }}
                      />
                    </Tap>
                  );
                })}
              </View>
              <Row between style={{ marginTop: spacing.sm }}>
                <T v="caption" c="textTertiary">
                  {s.daily[0]?.date.slice(5).replace('-', '/')}
                </T>
                <T v="caption" c="textTertiary">
                  Today
                </T>
              </Row>
            </Card>

            <SectionTitle title="Order pipeline" />
            <Card style={{ gap: spacing.sm }}>
              {pipeline.map(({ st, n }) => (
                <View key={st} accessible accessibilityLabel={`${STATUS_META[st as OrderStatus].label}: ${n}`}>
                  <Row between>
                    <T v="small">{STATUS_META[st as OrderStatus].label}</T>
                    <T v="smallBold">{n}</T>
                  </Row>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.muted, marginTop: 4, overflow: 'hidden' }}>
                    <View style={{ width: `${(n / maxPipe) * 100}%`, height: 6, borderRadius: 3, backgroundColor: n ? colors.sky : 'transparent' }} />
                  </View>
                </View>
              ))}
            </Card>

            <SectionTitle title="Money" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              <MiniStat icon="wallet-outline" label="Paid to partners" value={dollars(s.partnerPayoutCents)} />
              <MiniStat icon="heart-outline" label="Driver tips" value={dollars(s.tipsCents)} />
              <MiniStat icon="calculator-outline" label="Average order" value={money(s.avgOrderCents)} />
              <MiniStat icon="star-outline" label="Average rating" value={s.avgRating ? s.avgRating.toFixed(2) : 'None yet'} />
            </View>

            <SectionTitle title="Top laundries" action="See all" onAction={() => router.push('/admin-laundries')} />
            <Card padded={false}>
              {s.topLaundries.map((l, i) => (
                <Pressable
                  key={l.id}
                  onPress={() => router.push({ pathname: '/admin-laundry/[id]', params: { id: l.id } })}
                  accessibilityRole="button"
                  accessibilityLabel={`${l.name}, ${l.orders} delivered orders`}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.lg, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border, opacity: pressed ? 0.6 : 1 })}>
                  <T v="smallBold" c="textTertiary" style={{ width: 18 }}>
                    {i + 1}
                  </T>
                  <View style={{ flex: 1 }}>
                    <T v="title" numberOfLines={1}>
                      {l.name}
                    </T>
                    <T v="caption" c="textSecondary">
                      {l.orders} delivered · {Number(l.rating).toFixed(1)} rating
                    </T>
                  </View>
                  <T v="smallBold">{money(Number(l.gmvCents))}</T>
                </Pressable>
              ))}
            </Card>
          </>
        )}
      </ScrollView>
    </View>
  );
}
