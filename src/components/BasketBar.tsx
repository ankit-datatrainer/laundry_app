import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';

import { money } from '@/lib/format';
import { useApp } from '@/store';
import { radius, shadow, spacing, useTheme } from '@/theme';

import { T, Tap } from './ui';

/** Hook returning the current basket resolved against live laundry prices. */
export function useBasket() {
  const cart = useApp((s) => s.cart);
  const laundries = useApp((s) => s.laundries);
  const laundry = cart ? laundries.find((l) => l.id === cart.laundryId) : undefined;
  const lines = (cart?.lines ?? []).flatMap((l) => {
    const svc = laundry?.services.find((s) => s.id === l.itemId && s.available);
    return svc ? [{ ...svc, qty: l.qty, itemId: svc.id }] : [];
  });
  const subtotalCents = lines.reduce((s, l) => s + Math.round(l.priceCents * l.qty), 0);
  const hasWeight = lines.some((l) => l.unit === 'lb');
  return { cart, laundry, lines, subtotalCents, hasWeight, count: lines.length };
}

/** Floating "View basket" bar. Hidden when the basket is empty or belongs to another laundry (when `laundryId` is given). */
export function BasketBar({ bottom = 0, laundryId }: { bottom?: number; laundryId?: string }) {
  const { colors } = useTheme();
  const { laundry, count, subtotalCents, hasWeight } = useBasket();
  if (!laundry || !count || (laundryId && laundry.id !== laundryId)) return null;
  return (
    <Animated.View entering={FadeInDown.duration(260)} exiting={FadeOutDown.duration(180)} style={{ position: 'absolute', left: spacing.lg, right: spacing.lg, bottom }}>
      <Tap
        onPress={() => router.push('/basket')}
        accessibilityLabel={`View basket, ${count} ${count === 1 ? 'service' : 'services'} from ${laundry.name}, ${money(subtotalCents)}`}
        style={{ height: 60, borderRadius: radius.xl, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, gap: spacing.md, ...shadow('#000', 3) }}>
        <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
          <T v="smallBold" c="onAccent">
            {count}
          </T>
        </View>
        <View style={{ flex: 1 }}>
          <T v="bodyBold" c="onInk">
            View basket
          </T>
          <T v="caption" c="onInk" numberOfLines={1} style={{ opacity: 0.7 }}>
            {laundry.name}
          </T>
        </View>
        <T v="bodyBold" c="onInk">
          {hasWeight ? '~' : ''}
          {money(subtotalCents)}
        </T>
        <Ionicons name="chevron-forward" size={18} color={colors.onInk} />
      </Tap>
    </Animated.View>
  );
}
