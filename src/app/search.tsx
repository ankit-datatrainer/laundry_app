import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Platform, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BasketBar } from '@/components/BasketBar';
import { LaundryRow } from '@/components/domain';
import { Sheet } from '@/components/overlays';
import { Chip, Divider, EmptyState, IconButton, IconName, OptionCard, Row, T, goBack } from '@/components/ui';
import { CATEGORY_META, CATEGORY_ORDER } from '@/lib/format';
import type { ServiceCategory } from '@/lib/types';
import { useApp } from '@/store';
import { radius, spacing, typography, useTheme } from '@/theme';

type Sort = 'recommended' | 'rating' | 'distance' | 'price' | 'speed';
const SORTS: { key: Sort; label: string; sub: string }[] = [
  { key: 'recommended', label: 'Recommended', sub: 'Our best match for you' },
  { key: 'rating', label: 'Highest rated', sub: 'Based on customer reviews' },
  { key: 'distance', label: 'Nearest', sub: 'Closest to your address' },
  { key: 'price', label: 'Lowest price', sub: 'Cheapest matching service first' },
  { key: 'speed', label: 'Fastest turnaround', sub: 'Back to you soonest' },
];

export default function Search() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ category?: string }>();
  const laundries = useApp((s) => s.laundries);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<ServiceCategory | null>((params.category as ServiceCategory) ?? null);
  const [sort, setSort] = useState<Sort>('recommended');
  const [sortOpen, setSortOpen] = useState(false);
  const [ecoOnly, setEcoOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);

  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const priceFor = (id: string) => {
      const l = laundries.find((x) => x.id === id)!;
      const pool = l.services.filter((s) => s.available && (!category || s.category === category));
      return pool.length ? Math.min(...pool.map((s) => s.priceCents)) : Infinity;
    };
    const list = laundries.filter((l) => {
      if (category && !l.services.some((s) => s.category === category && s.available)) return false;
      if (ecoOnly && !l.eco) return false;
      if (openOnly && !l.acceptingOrders) return false;
      if (!needle) return true;
      const hay = [l.name, l.neighborhood, l.tagline, ...l.tags, ...l.services.map((s) => s.name), ...l.services.map((s) => CATEGORY_META[s.category].label)].join(' ').toLowerCase();
      return needle.split(/\s+/).every((w) => hay.includes(w));
    });
    const score = (l: (typeof list)[number]) => l.rating * 2 - l.distanceMi * 0.4 + (l.acceptingOrders ? 1 : -3);
    return list.sort((a, b) =>
      sort === 'rating' ? b.rating - a.rating : sort === 'distance' ? a.distanceMi - b.distanceMi : sort === 'price' ? priceFor(a.id) - priceFor(b.id) : sort === 'speed' ? a.turnaroundHrs - b.turnaroundHrs || a.expressHrs - b.expressHrs : score(b) - score(a),
    );
  }, [laundries, q, category, sort, ecoOnly, openOnly]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <Row gap={spacing.md} style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
        <IconButton name="chevron-back" label="Go back" onPress={() => goBack('/home')} />
        <View style={{ flex: 1, height: 48, borderRadius: radius.lg, backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.primary, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md }}>
          <Ionicons name="search" size={18} color={colors.textTertiary} />
          <TextInput
            value={q}
            onChangeText={setQ}
            autoFocus={!params.category}
            placeholder="Laundry, service or neighborhood"
            placeholderTextColor={colors.textTertiary}
            accessibilityLabel="Search"
            returnKeyType="search"
            maxFontSizeMultiplier={1.3}
            style={[typography.bodyMedium, { flex: 1, color: colors.text, paddingVertical: 0, height: 44 }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
          />
          {!!q && <IconButton name="close-circle" label="Clear search" tone="clear" size={30} color="textTertiary" onPress={() => setQ('')} />}
        </View>
      </Row>

      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm, paddingVertical: spacing.sm }}>
          <Chip label={SORTS.find((s) => s.key === sort)!.label} icon="swap-vertical" selected={sort !== 'recommended'} onPress={() => setSortOpen(true)} />
          <Chip label="Open now" selected={openOnly} onPress={() => setOpenOnly((v) => !v)} />
          <Chip label="Eco" icon="leaf" selected={ecoOnly} onPress={() => setEcoOnly((v) => !v)} />
          {CATEGORY_ORDER.map((c) => (
            <Chip key={c} label={CATEGORY_META[c].short} icon={CATEGORY_META[c].icon as IconName} selected={category === c} onPress={() => setCategory(category === c ? null : c)} />
          ))}
        </ScrollView>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingBottom: 140 }}>
        {category && (
          <View style={{ backgroundColor: colors.primarySoft, borderRadius: radius.lg, padding: spacing.lg, marginTop: spacing.sm, marginBottom: spacing.sm }}>
            <T v="h3" c="onPrimarySoft">
              {CATEGORY_META[category].label}
            </T>
            <T v="small" c="onPrimarySoft">
              {CATEGORY_META[category].blurb}
            </T>
          </View>
        )}
        <T v="caption" c="textTertiary" style={{ marginTop: spacing.md, marginBottom: spacing.xs }} accessibilityLiveRegion="polite">
          {results.length} {results.length === 1 ? 'LAUNDRY' : 'LAUNDRIES'} NEAR YOU
        </T>
        {results.map((l, i) => (
          <View key={l.id}>
            {i > 0 && <Divider />}
            <LaundryRow laundry={l} />
          </View>
        ))}
        {results.length === 0 && <EmptyState icon="search-outline" title="No matches" body="Try a different service or clear your filters to see every laundry near you." />}
      </ScrollView>

      <BasketBar bottom={Math.max(insets.bottom, spacing.lg)} />

      <Sheet visible={sortOpen} onClose={() => setSortOpen(false)} title="Sort by">
        <View style={{ gap: spacing.sm }}>
          {SORTS.map((s) => (
            <OptionCard
              key={s.key}
              title={s.label}
              subtitle={s.sub}
              selected={sort === s.key}
              onPress={() => {
                setSort(s.key);
                setSortOpen(false);
              }}
            />
          ))}
        </View>
      </Sheet>
    </View>
  );
}
