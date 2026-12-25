import { router } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { Statements } from '@/components/Statements';
import { useRoutes } from '@/lib/routes';
import { StatTile } from '@/components/domain';
import { Avatar, Badge, Card, Divider, EmptyState, Icon, Notice, PriceRow, Row, Screen, SectionTitle, Segmented, T, Tap } from '@/components/ui';
import { Business } from '@/config/brand';
import { dayName, money, shortDate, toDateKey } from '@/lib/format';
import { partnerPayout } from '@/lib/pricing';
import type { Order } from '@/lib/types';
import { useApp, useCurrentUser, useLaundry } from '@/store';
import { spacing, useTheme } from '@/theme';

type Period = '7' | '30';
const DAY = 86400000;
const deliveredAt = (o: Order) => o.pilot?.completedAt ?? o.timeline.find((t) => t.status === 'delivered')?.at ?? o.createdAt;

function Bars({ days }: { days: { key: string; label: string; cents: number; today: boolean; showLabel: boolean }[] }) {
  const { colors } = useTheme();
  const max = Math.max(1, ...days.map((d) => d.cents));
  const dense = days.length > 10;
  return (
    <View>
      <Row between style={{ marginBottom: spacing.sm }}>
        <T v="caption" c="textTertiary">
          Peak day {money(max === 1 ? 0 : max)}
        </T>
        <Row gap={6}>
          <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: colors.primary }} />
          <T v="caption" c="textTertiary">
            Today
          </T>
        </Row>
      </Row>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: dense ? 3 : spacing.sm, height: 132, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        {days.map((d) => (
          <View key={d.key} style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }} accessible accessibilityLabel={`${d.label}, ${money(d.cents)}`}>
            <View style={{ height: `${Math.max(2, (d.cents / max) * 100)}%`, borderTopLeftRadius: dense ? 3 : 8, borderTopRightRadius: dense ? 3 : 8, backgroundColor: d.today ? colors.primary : d.cents ? colors.onPrimarySoft : colors.mutedStrong, opacity: d.today || !d.cents ? 1 : 0.55 }} />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: dense ? 3 : spacing.sm, marginTop: 6 }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {days.map((d) => (
          <View key={d.key} style={{ flex: 1, alignItems: 'center', overflow: 'visible' }}>
            {d.showLabel && (
              <T v="caption" c={d.today ? 'text' : 'textTertiary'} numberOfLines={1} style={dense ? { width: 44, textAlign: 'center', fontSize: 10.5 } : undefined}>
                {d.label}
              </T>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

export default function Earnings() {
  const routes = useRoutes();
  const { colors } = useTheme();
  const user = useCurrentUser();
  const laundry = useLaundry(user?.laundryId);
  const allOrders = useApp((s) => s.orders);
  const [period, setPeriod] = useState<Period>('7');

  if (!laundry) {
    return (
      <Screen>
        <EmptyState icon="stats-chart-outline" title="No laundry on this account" body="Register your laundry to start earning." />
      </Screen>
    );
  }

  const n = period === '7' ? 7 : 30;
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (n - 1)).getTime();
  const delivered = allOrders.filter((o) => o.laundryId === laundry.id && o.status === 'delivered' && (!o.pilot || o.pilot.completedAt));
  const inPeriod = delivered.filter((o) => deliveredAt(o) >= start).sort((a, b) => deliveredAt(b) - deliveredAt(a));
  const total = inPeriod.reduce((s, o) => s + (o.pilot?.partnerCents ?? partnerPayout(o.pricing)), 0);
  const gross = inPeriod.reduce((s, o) => s + o.pricing.subtotalCents + o.pricing.expressFeeCents, 0);
  const avg = inPeriod.length ? Math.round(total / inPeriod.length) : 0;

  const days = Array.from({ length: n }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (n - 1 - i));
    const key = toDateKey(d);
    const cents = inPeriod.filter((o) => toDateKey(new Date(deliveredAt(o))) === key).reduce((s, o) => s + (o.pilot?.partnerCents ?? partnerPayout(o.pricing)), 0);
    const today = i === n - 1;
    return { key, label: n === 7 ? dayName(d.getDay()) : shortDate(d.getTime()), cents, today, showLabel: n === 7 || (n - 1 - i) % 7 === 3 };
  });

  // A weekly earnings estimate, independent of actual settlement dates.
  const sinceMonday = (now.getDay() + 6) % 7;
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday).getTime();
  const pending = delivered.filter((o) => deliveredAt(o) >= weekStart);
  const pendingCents = pending.reduce((s, o) => s + (o.pilot?.partnerCents ?? partnerPayout(o.pricing)), 0);
  const payoutDate = shortDate(weekStart + 7 * DAY);
  const rate = Math.round(Business.partnerCommissionRate * 100);

  return (
    <Screen>
      <T v="display" accessibilityRole="header" style={{ marginTop: spacing.sm }}>
        Earnings
      </T>
      <T c="textSecondary" style={{ marginTop: 4, marginBottom: spacing.lg }}>
        What you keep from completed orders, after the {rate}% commission.
      </T>
      {!!routes.board?.earnings.length && <Statements routes={routes} />}
      <Segmented
        value={period}
        onChange={setPeriod}
        options={[
          { value: '7', label: 'Last 7 days' },
          { value: '30', label: 'Last 30 days' },
        ]}
      />

      <Card style={{ marginTop: spacing.lg, gap: spacing.lg }}>
        <View>
          <T v="caption" c="textSecondary">
            Your payout, last {n} days
          </T>
          <T v="hero" adjustsFontSizeToFit numberOfLines={1}>
            {money(total)}
          </T>
        </View>
        <Bars days={days} />
      </Card>

      <Row gap={spacing.md} style={{ marginTop: spacing.md }} center={false}>
        <StatTile label="Orders delivered" value={String(inPeriod.length)} icon="checkmark-done-outline" tone="success" />
        <StatTile label="Average per order" value={money(avg)} icon="analytics-outline" tone="info" />
      </Row>

      <SectionTitle title="Weekly estimate" />
      <Card style={{ gap: spacing.md }}>
        <Row between center={false} gap={spacing.md}>
          <View style={{ flex: 1 }}>
            <T v="h1">{money(pendingCents)}</T>
            <T v="small" c="textSecondary">
              {pending.length} delivered order{pending.length === 1 ? '' : 's'} so far this week
            </T>
          </View>
          <Badge label="Estimate" tone="warning" icon="time-outline" />
        </Row>
        <Divider />
        <Row gap={spacing.md}>
          <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: colors.muted, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="calendar-outline" size={18} />
          </View>
          <View style={{ flex: 1 }}>
            <T v="bodyMedium">Week ending before {payoutDate}</T>
            <T v="small" c="textSecondary">
              See your statement for recorded transfers.
            </T>
          </View>
        </Row>
        <Notice text="This is an estimate that grows as you deliver orders. Refunds or garment claims on these orders can change the final amount. Your statement shows actual payments." />
      </Card>

      <SectionTitle title="How it adds up" />
      <Card>
        <PriceRow label="Order subtotals and express fees" value={money(gross)} />
        <PriceRow label={`Platform commission (${rate}%)`} value={money(total - gross)} />
        <Divider style={{ marginVertical: spacing.sm }} />
        <PriceRow label="Your payout" value={money(total)} bold tone="primary" hint="Customer tips go to drivers in full and are not shown here." />
      </Card>

      <SectionTitle title="Delivered orders" />
      {inPeriod.length ? (
        <Card padded={false}>
          {inPeriod.map((o, i) => (
            <View key={o.id}>
              {i > 0 && <Divider style={{ marginLeft: spacing.lg + 40 + spacing.md }} />}
              <Tap
                onPress={() => router.push({ pathname: '/job/[id]', params: { id: o.id } })}
                scaleTo={0.99}
                accessibilityLabel={`Order ${o.number}, ${o.customerName}, payout ${money(partnerPayout(o.pricing))}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, minHeight: 64 }}>
                <Avatar name={o.customerName} size={40} />
                <View style={{ flex: 1 }}>
                  <T v="title" numberOfLines={1}>
                    {o.customerName}
                  </T>
                  <T v="small" c="textSecondary">
                    {o.number} · {shortDate(deliveredAt(o))}
                    {o.speed === 'express' ? ' · Express' : ''}
                  </T>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <T v="price">{money(partnerPayout(o.pricing))}</T>
                  <T v="caption" c="textTertiary">
                    of {money(o.pricing.subtotalCents + o.pricing.expressFeeCents)}
                  </T>
                </View>
                <Icon name="chevron-forward" size={16} color="textTertiary" />
              </Tap>
            </View>
          ))}
        </Card>
      ) : (
        <EmptyState icon="wallet-outline" title="No payouts in this period" body="Pilot orders count toward earnings when customers confirm receipt." />
      )}
    </Screen>
  );
}
