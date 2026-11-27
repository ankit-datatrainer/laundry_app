/** Small building blocks shared by the super admin screens. */
import { Ionicons } from '@expo/vector-icons';
import React, { Children, ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View } from 'react-native';

import { radius, spacing, typography, useTheme } from '@/theme';

import type { Laundry } from '@/lib/types';

import { Badge, Button, Card, Divider, IconName, Notice, Row, T } from './ui';

export const dollars = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

/** Full-height loading or error state for an admin screen. */
export function AdminState({ loading, error, onRetry }: { loading: boolean; error?: string; onRetry: () => void }) {
  const { colors } = useTheme();
  if (error)
    return (
      <View style={{ gap: spacing.md, paddingVertical: spacing.xl }}>
        <Notice tone="danger" icon="cloud-offline-outline" title="Could not load" text={error} />
        <Button label="Try again" variant="secondary" size="md" icon="refresh" onPress={onRetry} />
      </View>
    );
  if (loading)
    return (
      <View style={{ paddingVertical: spacing.huge, alignItems: 'center', gap: spacing.md }} accessibilityLiveRegion="polite">
        <ActivityIndicator color={colors.text} />
        <T v="small" c="textSecondary">
          Loading
        </T>
      </View>
    );
  return null;
}

/** A card holding rows separated by hairlines. */
export function Group({ title, children, right }: { title?: string; children: ReactNode; right?: ReactNode }) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View style={{ marginTop: spacing.xl }}>
      {(title || right) && (
        <Row between style={{ marginBottom: spacing.sm, marginLeft: spacing.xs }}>
          {!!title && (
            <T v="overline" c="textSecondary" accessibilityRole="header">
              {title}
            </T>
          )}
          {right}
        </Row>
      )}
      <Card style={{ paddingVertical: spacing.xs }}>
        {rows.map((r, i) => (
          <View key={i}>
            {i > 0 && <Divider />}
            {r}
          </View>
        ))}
      </Card>
    </View>
  );
}

/** Label on the left, value on the right. */
export function KV({ label, value, tone }: { label: string; value: string; tone?: 'success' | 'danger' | 'textSecondary' }) {
  return (
    <Row between style={{ minHeight: 40, paddingVertical: spacing.xs }}>
      <T v="small" c="textSecondary">
        {label}
      </T>
      <T v="smallBold" c={tone ?? 'text'} style={{ flexShrink: 1, textAlign: 'right', marginLeft: spacing.md }}>
        {value}
      </T>
    </Row>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: 48, borderRadius: radius.lg, backgroundColor: colors.card, paddingHorizontal: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }}>
      <Ionicons name="search" size={18} color={colors.textSecondary} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textTertiary}
        accessibilityLabel={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        maxFontSizeMultiplier={1.3}
        style={[typography.bodyMedium, { flex: 1, color: colors.text, height: 44, paddingVertical: 0 }]}
      />
      {!!value && <Ionicons name="close-circle" size={18} color={colors.textTertiary} onPress={() => onChange('')} accessibilityLabel="Clear search" />}
    </View>
  );
}

/** Compact metric used in small stat rows. */
export function MiniStat({ label, value, icon }: { label: string; value: string; icon: IconName }) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, minWidth: '45%', backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.md, gap: 4, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }}>
      <Row gap={6}>
        <Ionicons name={icon} size={14} color={colors.textSecondary} />
        <T v="caption" c="textSecondary">
          {label}
        </T>
      </Row>
      <T v="h3">{value}</T>
    </View>
  );
}

export const matches = (needle: string, ...hay: (string | undefined | null)[]) => {
  const n = needle.trim().toLowerCase();
  return !n || hay.some((h) => (h ?? '').toLowerCase().includes(n));
};

/** Status badges for a laundry listing. */
export function LaundryBadges({ l }: { l: Laundry }) {
  return (
    <Row gap={6} style={{ flexWrap: 'wrap' }}>
      {l.suspended ? <Badge label="Suspended" tone="danger" icon="ban" /> : l.verified ? <Badge label="Verified" tone="success" icon="shield-checkmark" /> : <Badge label="Unverified" tone="warning" />}
      {!!l.featured && <Badge label="Featured" tone="accent" icon="star" />}
      {!l.acceptingOrders && !l.suspended && <Badge label="Paused" />}
      {!l.ownerId && <Badge label="Demo" />}
    </Row>
  );
}
