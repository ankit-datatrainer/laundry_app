import { Ionicons } from '@expo/vector-icons';
import React, { ReactNode } from 'react';
import { View } from 'react-native';

import { IconName, Radio, T, Tap } from '@/components/ui';
import { ONLINE_METHODS } from '@/lib/format';
import type { OnlineMethod } from '@/lib/types';
import { radius, spacing, useTheme } from '@/theme';

/** The online methods switched on by the admin. Apple Pay and Google Pay ride on cards. */
export function enabledMethods(methods: Record<OnlineMethod, boolean>) {
  return ONLINE_METHODS.filter((m) => methods[m.key] && ((m.key !== 'apple_pay' && m.key !== 'google_pay') || methods.card));
}

/** Small pills such as "Apple Pay", "Cash App Pay" so customers see how they can pay before they tap. */
export function MethodBadges({ methods, compact }: { methods: Record<OnlineMethod, boolean>; compact?: boolean }) {
  const { colors } = useTheme();
  const list = enabledMethods(methods);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }} accessible accessibilityLabel={`Accepted: ${list.map((m) => m.label).join(', ')}`}>
      {list.map((m) => (
        <View
          key={m.key}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: compact ? 3 : 5, borderRadius: radius.pill, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
          <Ionicons name={m.icon as IconName} size={compact ? 12 : 13} color={colors.text} />
          <T v="caption" style={{ fontSize: compact ? 11 : 12 }}>
            {m.key === 'card' ? 'Cards' : m.label}
          </T>
        </View>
      ))}
    </View>
  );
}

/** A selectable way to pay, with optional extra content (method badges, a card summary). */
export function PayOption({
  title,
  subtitle,
  icon,
  selected,
  disabled,
  onPress,
  children,
  right,
}: {
  title: string;
  subtitle?: string;
  icon: IconName;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
  children?: ReactNode;
  right?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Tap
      onPress={onPress}
      disabled={disabled}
      feedback="select"
      scaleTo={0.985}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={`${title}${subtitle ? `. ${subtitle}` : ''}`}
      style={{
        gap: spacing.md,
        padding: spacing.lg,
        borderRadius: radius.lg,
        borderWidth: 1.5,
        borderColor: selected ? colors.primary : colors.border,
        backgroundColor: selected ? colors.primarySoft : colors.card,
        opacity: disabled ? 0.55 : 1,
      }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: selected ? colors.ink : colors.muted, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={20} color={selected ? colors.onInk : colors.text} />
        </View>
        <View style={{ flex: 1 }}>
          <T v="title">{title}</T>
          {!!subtitle && (
            <T v="small" c="textSecondary">
              {subtitle}
            </T>
          )}
        </View>
        {right ?? <Radio selected={selected} />}
      </View>
      {children}
    </Tap>
  );
}
