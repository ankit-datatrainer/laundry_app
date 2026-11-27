import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import { AdminState, LaundryBadges, SearchBox, matches } from '@/components/admin-ui';
import { Monogram } from '@/components/Cover';
import { EmptyState, Gap, RatingInline, Row, Screen, Segmented, T } from '@/components/ui';
import { admin, useAdminQuery } from '@/lib/admin';
import type { Laundry } from '@/lib/types';
import { radius, spacing, useTheme } from '@/theme';

type Filter = 'all' | 'unverified' | 'featured' | 'suspended';
const FILTERS: Record<Filter, (l: Laundry) => boolean> = {
  all: () => true,
  unverified: (l) => !l.verified && !l.suspended,
  featured: (l) => !!l.featured,
  suspended: (l) => !!l.suspended,
};

export default function AdminLaundries() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ filter?: string }>();
  const [filter, setFilter] = useState<Filter>((params.filter as Filter) in FILTERS ? (params.filter as Filter) : 'all');
  const [q, setQ] = useState('');
  const { data, error, loading, refresh } = useAdminQuery(admin.laundries);
  const all = data ?? [];
  const list = all.filter(FILTERS[filter]).filter((l) => matches(q, l.name, l.neighborhood, l.city, l.zip));

  return (
    <Screen>
      <T v="display" accessibilityRole="header" style={{ marginTop: spacing.sm }}>
        Laundries
      </T>
      <T c="textSecondary" style={{ marginTop: 2 }}>
        Verify, feature or suspend partner listings.
      </T>
      <Gap h={spacing.lg} />
      <SearchBox value={q} onChange={setQ} placeholder="Name, neighborhood or ZIP" />
      <Gap h={spacing.md} />
      <Segmented
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All', count: all.length },
          { value: 'unverified', label: 'To verify', count: all.filter(FILTERS.unverified).length },
          { value: 'featured', label: 'Featured' },
          { value: 'suspended', label: 'Suspended', count: all.filter(FILTERS.suspended).length },
        ]}
      />
      <Gap h={spacing.md} />
      {!data ? (
        <AdminState loading={loading} error={error} onRetry={refresh} />
      ) : list.length === 0 ? (
        <EmptyState icon="storefront-outline" title="No laundries here" body={q ? 'Nothing matches your search.' : 'Laundries in this group will show up here.'} />
      ) : (
        <View style={{ backgroundColor: colors.card, borderRadius: radius.xl, overflow: 'hidden' }}>
          {list.map((l, i) => (
            <Pressable
              key={l.id}
              onPress={() => router.push({ pathname: '/admin-laundry/[id]', params: { id: l.id } })}
              accessibilityRole="button"
              accessibilityLabel={`${l.name}, ${l.neighborhood}`}
              style={({ pressed }) => ({ flexDirection: 'row', gap: spacing.md, padding: spacing.lg, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border, opacity: pressed ? 0.6 : 1 })}>
              <Monogram cover={l.cover} size={52} />
              <View style={{ flex: 1, gap: 4 }}>
                <Row between>
                  <T v="title" numberOfLines={1} style={{ flex: 1, paddingRight: spacing.sm }}>
                    {l.name}
                  </T>
                  <RatingInline rating={l.rating} count={l.reviewCount} />
                </Row>
                <T v="small" c="textSecondary" numberOfLines={1}>
                  {l.neighborhood || l.city} · {l.services.length} services · {l.ordersCompleted.toLocaleString('en-US')} orders
                </T>
                <LaundryBadges l={l} />
              </View>
            </Pressable>
          ))}
        </View>
      )}
      <Gap h={spacing.huge} />
    </Screen>
  );
}
