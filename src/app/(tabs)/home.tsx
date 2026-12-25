import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BasketBar } from '@/components/BasketBar';
import { Monogram, ServiceThumb } from '@/components/Cover';
import { LaundryCard } from '@/components/domain';
import { ProgressRing } from '@/components/Illustrations';
import { Sheet, toast } from '@/components/overlays';
import { Avatar, Button, Card, Chip, Gap, Icon, IconButton, IconName, OptionCard, Row, SectionTitle, T, Tap } from '@/components/ui';
import { CATEGORY_META, CATEGORY_ORDER, STATUS_FLOW, STATUS_META, addressLine, greeting, customerPending, pilotLabel, money, slotLabel } from '@/lib/format';
import type { Laundry, OrderStatus } from '@/lib/types';
import { useApp, useCurrentUser, useUnreadCount } from '@/store';
import { fonts, radius, spacing, useTheme } from '@/theme';

type Filter = 'all' | 'top' | 'fast' | 'eco' | 'value' | 'express';
const FILTERS: { key: Filter; label: string; icon?: IconName }[] = [
  { key: 'all', label: 'All' },
  { key: 'top', label: 'Top rated', icon: 'star' },
  { key: 'fast', label: 'Nearest', icon: 'location' },
  { key: 'express', label: 'Same-day', icon: 'flash' },
  { key: 'eco', label: 'Eco', icon: 'leaf' },
  { key: 'value', label: 'Best value', icon: 'pricetag' },
];

const applyFilter = (list: Laundry[], f: Filter) => {
  const l = [...list];
  switch (f) {
    case 'top':
      return l.filter((x) => x.rating >= 4.7).sort((a, b) => b.rating - a.rating);
    case 'fast':
      return l.sort((a, b) => a.distanceMi - b.distanceMi);
    case 'express':
      return l.filter((x) => x.expressAvailable && x.expressHrs <= 12);
    case 'eco':
      return l.filter((x) => x.eco);
    case 'value':
      return l.sort((a, b) => a.priceLevel - b.priceLevel || b.rating - a.rating);
    default:
      return l.sort((a, b) => Number(b.acceptingOrders) - Number(a.acceptingOrders) || a.distanceMi - b.distanceMi);
  }
};

const progressOf = (st: OrderStatus) => Math.max(0.05, (STATUS_FLOW.indexOf(st) + 1) / STATUS_FLOW.length);

export default function Home() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();
  // Three tiles per row: screen minus page padding and gaps, minus the tile's own padding.
  const tileSize = Math.floor((Math.min(screenW, 480) - spacing.xl * 2 - spacing.md * 2) / 3) - 12;
  const user = useCurrentUser();
  const laundries = useApp((s) => s.laundries);
  const orders = useApp((s) => s.orders);
  const setDefaultAddress = useApp((s) => s.setDefaultAddress);
  const unread = useUnreadCount();
  const [filter, setFilter] = useState<Filter>('all');
  const [addrOpen, setAddrOpen] = useState(false);

  const myOrders = useMemo(() => orders.filter((o) => o.customerId === user?.id), [orders, user?.id]);
  const active = myOrders.find(customerPending);
  const activeCount = myOrders.filter(customerPending).length;
  const again = useMemo(() => {
    const ids = [...new Set(myOrders.filter((o) => o.status === 'delivered').map((o) => o.laundryId))];
    return ids.map((id) => laundries.find((l) => l.id === id)).filter(Boolean) as Laundry[];
  }, [myOrders, laundries]);
  const featured = laundries.filter((l) => l.featured);
  const list = useMemo(() => applyFilter(laundries, filter), [laundries, filter]);

  if (!user) return null;
  const address = user.addresses.find((a) => a.id === user.defaultAddressId) ?? user.addresses[0];
  const firstOrder = myOrders.length === 0 && !user.usedPromos.includes('FRESH20');

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <LinearGradient pointerEvents="none" colors={isDark ? ['#123247', colors.bg] : ['#C7E3F3', colors.bg]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 380 }} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: insets.top + spacing.sm, paddingBottom: spacing.xxl }}>
        {/* Top bar: address on the left, alerts and profile on the right */}
        <Row between style={{ paddingHorizontal: spacing.xl }}>
          <Pressable
            onPress={() => (user.addresses.length ? setAddrOpen(true) : router.push('/address-form'))}
            accessibilityRole="button"
            accessibilityLabel={address ? `Pickup address: ${address.label}, ${addressLine(address)}. Change` : 'Add a pickup address'}
            hitSlop={8}
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 }}>
            <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="location-outline" size={20} color={colors.text} />
            </View>
            <View style={{ flex: 1 }}>
              <T v="caption" c="textSecondary">
                Deliver to
              </T>
              <Row gap={4}>
                <T v="smallBold" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {address ? `${address.label} · ${address.line1}` : 'Add your address'}
                </T>
                <Ionicons name="chevron-down" size={14} color={colors.text} />
              </Row>
            </View>
          </Pressable>
          <Row gap={spacing.sm}>
            <IconButton name="notifications-outline" label={`Notifications${unread ? `, ${unread} unread` : ''}`} badge={unread} onPress={() => router.push('/notifications')} />
            <Tap onPress={() => router.push('/account')} accessibilityLabel="Your account" hitSlop={2}>
              <Avatar name={user.name} size={44} tone="ink" />
            </Tap>
          </Row>
        </Row>

        {/* Headline + search */}
        <Animated.View entering={FadeInDown.duration(400)} style={{ paddingHorizontal: spacing.xl, marginTop: spacing.xl }}>
          <T v="small" c="textSecondary">
            {greeting()}, {user.name.split(' ')[0]}
          </T>
          <T v="display" accessibilityRole="header" style={{ marginTop: 4 }}>
            Fresh clothes, without the laundry day.
          </T>
          <Row gap={spacing.sm} style={{ marginTop: spacing.lg }}>
            <Tap
              onPress={() => router.push('/search')}
              scaleTo={0.985}
              accessibilityLabel="Search laundries and services"
              style={{ flex: 1, height: 52, borderRadius: radius.lg, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg }}>
              <Ionicons name="search" size={19} color={colors.textSecondary} />
              <T c="textTertiary" style={{ flex: 1 }} numberOfLines={1}>
                Search laundries or services
              </T>
            </Tap>
            <Tap
              onPress={() => router.push('/search')}
              accessibilityLabel="Filters"
              style={{ width: 52, height: 52, borderRadius: radius.lg, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="options-outline" size={21} color={colors.onInk} />
            </Tap>
          </Row>
        </Animated.View>

        {/* Active order, as the reference's "in progress" card */}
        {active && (
          <Animated.View entering={FadeInDown.duration(400).delay(80)} style={{ paddingHorizontal: spacing.xl, marginTop: spacing.lg }}>
            <Tap
              onPress={() => router.push({ pathname: '/order/[id]', params: { id: active.id } })}
              scaleTo={0.985}
              accessibilityLabel={`Track order ${active.number}: ${pilotLabel(active) ?? STATUS_META[active.status].label}`}
              style={{ borderRadius: radius.xl, backgroundColor: colors.primarySoft, padding: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              <View style={{ flex: 1, gap: 4 }}>
                <T v="caption" c="onPrimarySoft" numberOfLines={1}>
                  {active.laundryName} · {active.number}
                </T>
                <T v="h3" c="onPrimarySoft">
                  {activeCount > 1 ? `You have ${activeCount} orders in progress` : pilotLabel(active) ?? STATUS_META[active.status].label}
                </T>
                <Row gap={6}>
                  <T v="small" c="onPrimarySoft" numberOfLines={1} style={{ flexShrink: 0 }}>
                    {['picked_up', 'processing', 'ready', 'out_for_delivery', 'delivered'].includes(active.status) ? 'Delivery' : 'Pickup'}
                  </T>
                  <View style={{ width: 1, height: 12, backgroundColor: colors.onPrimarySoft, opacity: 0.4 }} />
                  <T v="small" c="onPrimarySoft" numberOfLines={1} style={{ fontFamily: fonts.displayItalic, flexShrink: 1 }}>
                    {slotLabel(['picked_up', 'processing', 'ready', 'out_for_delivery', 'delivered'].includes(active.status) ? active.delivery : active.pickup)}
                  </T>
                </Row>
              </View>
              <ProgressRing pct={progressOf(active.status)} label={`${Math.round(progressOf(active.status) * 100)}%`} sub="Finish" size={66} />
            </Tap>
          </Animated.View>
        )}

        {/* Categories */}
        <View style={{ paddingHorizontal: spacing.xl }}>
          <SectionTitle title="What needs cleaning?" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
            {CATEGORY_ORDER.map((c, i) => {
              const m = CATEGORY_META[c];
              return (
                <Animated.View key={c} entering={FadeInDown.duration(350).delay(100 + i * 40)} style={{ width: '30%', flexGrow: 1 }}>
                  <Tap
                    onPress={() => router.push({ pathname: '/search', params: { category: c } })}
                    accessibilityLabel={m.label}
                    style={{ backgroundColor: colors.card, borderRadius: radius.lg, padding: 6, gap: 6 }}>
                    <View>
                      <ServiceThumb category={c} size={tileSize} />
                      <View style={{ position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 7, backgroundColor: i % 2 ? colors.sky : colors.orange, alignItems: 'center', justifyContent: 'center' }}>
                        <Ionicons name={m.icon as IconName} size={12} color={colors.onBadge} />
                      </View>
                    </View>
                    <T v="smallBold" numberOfLines={1} style={{ paddingHorizontal: 4, paddingBottom: 4 }}>
                      {m.short}
                    </T>
                  </Tap>
                </Animated.View>
              );
            })}
          </View>
        </View>

        {/* Promo / credit */}
        {(firstOrder || user.creditCents > 0) && (
          <View style={{ paddingHorizontal: spacing.xl, marginTop: spacing.xl }}>
            <View style={{ backgroundColor: colors.accent, borderRadius: radius.xl, padding: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: spacing.md, overflow: 'hidden' }}>
              <View style={{ position: 'absolute', right: -24, top: -24, width: 120, height: 120, borderRadius: 60, backgroundColor: 'rgba(255,255,255,0.25)' }} />
              <View style={{ flex: 1 }}>
                <T v="h3" c="onAccent">
                  {firstOrder ? '20% off your first order' : `You have ${money(user.creditCents)} in credit`}
                </T>
                <T v="small" c="onAccent" style={{ opacity: 0.8 }}>
                  {firstOrder ? 'Use code FRESH20 at checkout. Up to $15 off.' : 'Applied automatically at checkout.'}
                </T>
              </View>
              <Ionicons name={firstOrder ? 'pricetag' : 'gift'} size={30} color={colors.onAccent} />
            </View>
          </View>
        )}

        {/* Order again */}
        {again.length > 0 && (
          <>
            <View style={{ paddingHorizontal: spacing.xl }}>
              <SectionTitle title="Order again" action="All orders" onAction={() => router.push('/orders')} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.xl, gap: spacing.md }}>
              {again.map((l) => (
                <Card key={l.id} onPress={() => router.push({ pathname: '/laundry/[id]', params: { id: l.id } })} accessibilityLabel={`Order again from ${l.name}`} style={{ width: 220, padding: spacing.md }}>
                  <Row gap={spacing.md}>
                    <Monogram cover={l.cover} size={46} />
                    <View style={{ flex: 1 }}>
                      <T v="title" numberOfLines={1}>
                        {l.name}
                      </T>
                      <T v="small" c="textSecondary" numberOfLines={1}>
                        {l.neighborhood}
                      </T>
                    </View>
                    <Icon name="refresh" size={18} color="primary" />
                  </Row>
                </Card>
              ))}
            </ScrollView>
          </>
        )}

        {/* Featured */}
        <View style={{ paddingHorizontal: spacing.xl }}>
          <SectionTitle title="Loved in your neighborhood" />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.xl, gap: spacing.md, paddingBottom: 6 }} snapToInterval={292} decelerationRate="fast">
          {featured.map((l) => (
            <LaundryCard key={l.id} laundry={l} width={280} />
          ))}
        </ScrollView>

        {/* All nearby */}
        <View style={{ paddingHorizontal: spacing.xl }}>
          <SectionTitle title="Laundries near you" />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.xl, gap: spacing.sm }}>
          {FILTERS.map((f) => (
            <Chip key={f.key} label={f.label} icon={f.icon} selected={filter === f.key} onPress={() => setFilter(f.key)} />
          ))}
        </ScrollView>
        <View style={{ paddingHorizontal: spacing.xl, gap: spacing.lg, marginTop: spacing.lg }}>
          {list.map((l) => (
            <LaundryCard key={l.id} laundry={l} />
          ))}
          {list.length === 0 && (
            <Card>
              <T v="title">No laundries match this filter</T>
              <T v="small" c="textSecondary">
                Try another filter to see more options near you.
              </T>
              <Gap h={spacing.md} />
              <Button label="Show all" size="sm" variant="secondary" full={false} onPress={() => setFilter('all')} />
            </Card>
          )}
        </View>
      </ScrollView>

      <BasketBar bottom={spacing.md} />

      <Sheet visible={addrOpen} onClose={() => setAddrOpen(false)} title="Pickup & delivery address" subtitle="Your driver collects from and returns to this address.">
        <View style={{ gap: spacing.md }}>
          {user.addresses.map((a) => (
            <OptionCard
              key={a.id}
              title={a.label}
              subtitle={`${addressLine(a)}, ${a.city}, ${a.state} ${a.zip}`}
              icon={a.label === 'Home' ? 'home-outline' : a.label === 'Work' ? 'briefcase-outline' : 'location-outline'}
              selected={a.id === address?.id}
              onPress={() => {
                setDefaultAddress(a.id);
                setAddrOpen(false);
                toast(`Pickup set to ${a.label}`);
              }}
            />
          ))}
          <Button
            label="Add a new address"
            variant="secondary"
            icon="add"
            onPress={() => {
              setAddrOpen(false);
              router.push('/address-form');
            }}
          />
        </View>
      </Sheet>
    </View>
  );
}
