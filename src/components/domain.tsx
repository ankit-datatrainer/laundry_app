import { Ionicons } from '@expo/vector-icons';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { STATUS_FLOW, STATUS_META, pilotLabel, clock, isActive, money, moneyShort, qtyLabel, shortDate, slotLabel, turnaroundLabel } from '@/lib/format';
import type { Laundry, Order, OrderStatus } from '@/lib/types';
import { useApp, useCurrentUser } from '@/store';
import { fonts, radius, shadow, spacing, useTheme } from '@/theme';

import { Cover, Monogram } from './Cover';
import { Badge, Card, IconName, RatingInline, Row, T, Tap, haptic } from './ui';

/* ------------------------------ Tab bar ------------------------------ */

export function AppTabBar({ state, descriptors, emitter, navigateToTab, icons }: BottomTabBarProps & { icons: Record<string, [IconName, IconName]> }) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    // Floating pill, as in the brand reference: the active tab expands into a dark capsule with its label.
    <View style={{ backgroundColor: colors.bg, paddingHorizontal: spacing.lg, paddingTop: spacing.xs, paddingBottom: Math.max(insets.bottom, spacing.md) }}>
      <View
        accessibilityRole="tablist"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: colors.tabBar,
          borderRadius: 34,
          padding: 7,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.border,
          maxWidth: 440,
          width: '100%',
          alignSelf: 'center',
          ...(isDark ? {} : shadow(colors.shadow, 2)),
        }}>
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const focused = state.index === index;
          const pair = icons[route.name];
          if (!pair) return null;
          const label = (options.title ?? route.name) as string;
          const badge = options.tabBarBadge;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={badge ? `${label}, ${badge} new` : label}
              onPress={() => {
                haptic('select');
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) navigateToTab(route.key);
              }}
              style={{
                height: 50,
                minWidth: 50,
                borderRadius: 25,
                paddingHorizontal: focused ? 18 : 0,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                backgroundColor: focused ? colors.ink : 'transparent',
              }}>
              <Ionicons name={focused ? pair[0] : pair[1]} size={21} color={focused ? colors.onInk : colors.textSecondary} />
              {focused && (
                <Text allowFontScaling={false} numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.onInk }}>
                  {label}
                </Text>
              )}
              {!!badge && (
                <View style={{ position: 'absolute', top: 4, right: focused ? 6 : 4, minWidth: 17, height: 17, borderRadius: 9, backgroundColor: colors.orange, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 2, borderColor: focused ? colors.ink : colors.tabBar }}>
                  <Text allowFontScaling={false} style={{ color: '#fff', fontSize: 9.5, fontFamily: fonts.bold }}>{badge}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/* --------------------------- Laundry cards --------------------------- */

export function FavoriteButton({ laundryId, glass = true }: { laundryId: string; glass?: boolean }) {
  const { colors } = useTheme();
  const user = useCurrentUser();
  const toggle = useApp((s) => s.toggleFavorite);
  const on = !!user?.favorites.includes(laundryId);
  return (
    <Tap
      onPress={() => toggle(laundryId)}
      feedback="select"
      hitSlop={6}
      accessibilityLabel={on ? 'Remove from saved' : 'Save laundry'}
      accessibilityState={{ selected: on }}
      style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: glass ? 'rgba(0,0,0,0.32)' : colors.muted, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={on ? 'heart' : 'heart-outline'} size={20} color={on ? '#FF6B81' : glass ? '#fff' : colors.text} />
    </Tap>
  );
}

const startingPrice = (l: Laundry) => {
  const wf = l.services.find((s) => s.unit === 'lb' && s.available);
  if (wf) return `${money(wf.priceCents)}/lb`;
  const min = l.services.filter((s) => s.available).sort((a, b) => a.priceCents - b.priceCents)[0];
  return min ? `From ${money(min.priceCents)}` : '';
};

export function LaundryMeta({ laundry }: { laundry: Laundry }) {
  return (
    <Row gap={6} style={{ flexWrap: 'wrap' }}>
      <T v="small" c="textSecondary">
        {laundry.distanceMi.toFixed(1)} mi
      </T>
      <T v="small" c="textTertiary">
        ·
      </T>
      <T v="small" c="textSecondary">
        {turnaroundLabel(laundry.turnaroundHrs)}
      </T>
      <T v="small" c="textTertiary">
        ·
      </T>
      <T v="small" c="textSecondary">
        {startingPrice(laundry)}
      </T>
    </Row>
  );
}

export function LaundryCard({ laundry, width }: { laundry: Laundry; width?: number }) {
  const closed = !laundry.acceptingOrders;
  return (
    <View style={{ width }}>
    <Card
      padded={false}
      onPress={() => router.push({ pathname: '/laundry/[id]', params: { id: laundry.id } })}
      accessibilityLabel={`${laundry.name}, ${laundry.neighborhood}, rated ${laundry.rating || 'new'}, ${laundry.distanceMi} miles away`}
      style={{ overflow: 'hidden' }}>
      <Cover cover={laundry.cover} height={width ? 128 : 148} rounded={0}>
        <View style={{ position: 'absolute', top: spacing.md, left: spacing.md, flexDirection: 'row', gap: 6 }}>
          {closed ? <Badge label="Paused" tone="neutral" /> : laundry.tags[0] && <Badge label={laundry.tags[0]} tone="accent" />}
          {laundry.eco && <Badge label="Eco" tone="success" icon="leaf" />}
        </View>
      </Cover>
      <View style={{ padding: spacing.lg, gap: 4 }}>
        <Row between>
          <T v="h3" numberOfLines={1} style={{ flex: 1, paddingRight: spacing.sm }}>
            {laundry.name}
          </T>
          <RatingInline rating={laundry.rating} count={laundry.reviewCount} />
        </Row>
        <T v="small" c="textSecondary" numberOfLines={1}>
          {laundry.neighborhood} · {laundry.tagline}
        </T>
        <Row between style={{ marginTop: 6 }}>
          <LaundryMeta laundry={laundry} />
          {laundry.deliveryFeeCents === 0 ? <Badge label="Free delivery" tone="primary" /> : null}
        </Row>
      </View>
    </Card>
      {/* Sibling, not child: a button inside a button is invalid on web and confusing for screen readers. */}
      <View style={{ position: 'absolute', top: spacing.sm, right: spacing.sm }}>
        <FavoriteButton laundryId={laundry.id} />
      </View>
    </View>
  );
}

export function LaundryRow({ laundry }: { laundry: Laundry }) {
  const { colors } = useTheme();
  return (
    <Tap
      onPress={() => router.push({ pathname: '/laundry/[id]', params: { id: laundry.id } })}
      scaleTo={0.985}
      accessibilityLabel={`${laundry.name}, ${laundry.neighborhood}`}
      style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center', paddingVertical: spacing.md }}>
      <Monogram cover={laundry.cover} size={60} />
      <View style={{ flex: 1, gap: 2 }}>
        <Row between>
          <T v="title" numberOfLines={1} style={{ flex: 1, paddingRight: spacing.sm }}>
            {laundry.name}
          </T>
          <RatingInline rating={laundry.rating} />
        </Row>
        <T v="small" c="textSecondary" numberOfLines={1}>
          {laundry.neighborhood} · {laundry.tags.slice(0, 2).join(' · ')}
        </T>
        <LaundryMeta laundry={laundry} />
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
    </Tap>
  );
}

/* ------------------------------ Orders ------------------------------ */

export function StatusBadge({ status, partner, order }: { status: OrderStatus; partner?: boolean; order?: Order }) {
  const label = order && pilotLabel(order);
  if (label) return <Badge label={label} tone={order?.pilot?.completedAt ? 'success' : status === 'delivered' || order?.pilot?.proposal ? 'warning' : 'info'} />;
  const m = STATUS_META[status];
  return <Badge label={partner ? m.partner : m.label} tone={m.tone} icon={m.icon as IconName} />;
}

export const orderSummary = (o: Order) =>
  o.lines
    .map((l) => `${qtyLabel(l.qty, l.unit)} ${l.name}`)
    .slice(0, 2)
    .join(', ') + (o.lines.length > 2 ? ` +${o.lines.length - 2} more` : '');

export function ProgressDots({ status }: { status: OrderStatus }) {
  const { colors } = useTheme();
  const idx = STATUS_FLOW.indexOf(status);
  const stages = [0, 3, 4, 5, 7]; // placed, picked up, cleaning, ready, delivered
  return (
    <View style={{ flexDirection: 'row', gap: 4 }} accessibilityLabel={`Progress: ${STATUS_META[status].label}`}>
      {stages.map((s, i) => (
        <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: idx >= s ? colors.sky : colors.mutedStrong }} />
      ))}
    </View>
  );
}

export function OrderCard({ order, laundry, partner }: { order: Order; laundry?: Laundry; partner?: boolean }) {
  const active = isActive(order.status);
  return (
    <Card
      onPress={() => router.push(partner ? { pathname: '/job/[id]', params: { id: order.id } } : { pathname: '/order/[id]', params: { id: order.id } })}
      accessibilityLabel={`Order ${order.number}, ${partner ? order.customerName : order.laundryName}, ${pilotLabel(order) ?? STATUS_META[order.status].label}`}
      style={{ gap: spacing.md }}>
      <Row gap={spacing.md}>
        {!partner && laundry && <Monogram cover={laundry.cover} size={46} />}
        <View style={{ flex: 1 }}>
          <T v="title" numberOfLines={1}>
            {partner ? order.customerName : order.laundryName}
          </T>
          <T v="small" c="textSecondary">
            {order.number} · {shortDate(order.createdAt)}
            {partner ? ` · ${clock(order.createdAt)}` : ''}
          </T>
        </View>
        <T v="price">
          {order.estimated ? '~' : ''}
          {money(order.pricing.totalCents)}
        </T>
      </Row>
      <T v="small" c="textSecondary" numberOfLines={1}>
        {orderSummary(order)}
      </T>
      {active && !partner && <ProgressDots status={order.status} />}
      <Row between style={{ flexWrap: 'wrap', gap: spacing.xs }}>
        <StatusBadge order={order} status={order.status} partner={partner} />
        <Row gap={6}>
          {order.speed === 'express' && <Badge label="Express" tone="warning" icon="flash" />}
          {active && (
            <T v="caption" c="textSecondary">
              {['picked_up', 'processing', 'ready', 'out_for_delivery'].includes(order.status) ? `Delivery ${slotLabel(order.delivery)}` : `Pickup ${slotLabel(order.pickup)}`}
            </T>
          )}
        </Row>
      </Row>
    </Card>
  );
}

export function Timeline({ order }: { order: Order }) {
  const { colors } = useTheme();
  const ended = order.status === 'cancelled' || order.status === 'declined';
  const steps: OrderStatus[] = ended ? [...order.timeline.map((t) => t.status)] : STATUS_FLOW;
  const reached = (s: OrderStatus) => order.timeline.find((t) => t.status === s);
  return (
    <View>
      {steps.map((s, i) => {
        const hit = reached(s);
        const current = s === order.status;
        const m = STATUS_META[s];
        const bad = s === 'cancelled' || s === 'declined';
        const done = !!hit && !current;
        const dot = bad ? colors.danger : current && s !== 'delivered' ? colors.orange : colors.sky;
        return (
          <View key={`${s}-${i}`} style={{ flexDirection: 'row', gap: spacing.md, minHeight: 54 }} accessible accessibilityLabel={`${m.label}${hit ? `, ${clock(hit.at)}` : ', pending'}`}>
            <View style={{ alignItems: 'center', width: 28 }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: hit ? dot : 'transparent', borderWidth: hit ? 0 : 1.5, borderStyle: 'dashed', borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' }}>
                {hit && <Ionicons name={current && !bad && s !== 'delivered' ? (m.icon as IconName) : bad ? 'close' : 'checkmark'} size={15} color={colors.onBadge} />}
              </View>
              {i < steps.length - 1 && <View style={{ flex: 1, width: 2, borderRadius: 1, backgroundColor: reached(steps[i + 1]) ? colors.sky : colors.mutedStrong, marginVertical: 3 }} />}
            </View>
            <View style={{ flex: 1, paddingBottom: spacing.md }}>
              <Row between>
                <T v={current ? 'bodyBold' : 'bodyMedium'} c={hit || done ? 'text' : 'textTertiary'}>
                  {m.label}
                </T>
                {hit && (
                  <T v="caption" c="textTertiary">
                    {clock(hit.at)}
                  </T>
                )}
              </Row>
              {current && (
                <T v="small" c="textSecondary">
                  {pilotLabel(order) ?? m.customer}
                </T>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function StatTile({ label, value, icon, tone = 'primary', sub }: { label: string; value: string; icon: IconName; tone?: 'primary' | 'warning' | 'success' | 'info'; sub?: string }) {
  const { colors } = useTheme();
  const bg = { primary: colors.primarySoft, warning: colors.warningSoft, success: colors.successSoft, info: colors.infoSoft }[tone];
  const fg = { primary: colors.onPrimarySoft, warning: colors.warning, success: colors.success, info: colors.info }[tone];
  return (
    <Card style={{ flex: 1, gap: spacing.sm, padding: spacing.md + 2 }}>
      <View style={{ width: 34, height: 34, borderRadius: radius.md, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={18} color={fg} />
      </View>
      <T v="h1" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </T>
      <T v="caption" c="textSecondary" numberOfLines={1}>
        {label}
      </T>
      {!!sub && (
        <T v="caption" c="textTertiary" numberOfLines={1}>
          {sub}
        </T>
      )}
    </Card>
  );
}

export { moneyShort };
