import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import { AdminState, SearchBox, matches } from '@/components/admin-ui';
import { StatusBadge } from '@/components/domain';
import { Badge, Chip, EmptyState, Gap, Row, Screen, Segmented, T } from '@/components/ui';
import { admin, useAdminQuery } from '@/lib/admin';
import { isActive, money, timeAgo } from '@/lib/format';
import type { Order } from '@/lib/types';
import { radius, spacing, useTheme } from '@/theme';

type Filter = 'all' | 'active' | 'issues' | 'delivered' | 'cancelled';
const openIssue = (o: Order) => !!o.issue && !o.issue.resolved;
const FILTERS: Record<Filter, (o: Order) => boolean> = {
  all: () => true,
  active: (o) => isActive(o.status),
  issues: openIssue,
  delivered: (o) => o.status === 'delivered',
  cancelled: (o) => o.status === 'cancelled' || o.status === 'declined',
};

export default function AdminOrders() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ filter?: string }>();
  const [filter, setFilter] = useState<Filter>((params.filter as Filter) in FILTERS ? (params.filter as Filter) : 'all');
  const [dispatch, setDispatch] = useState(false);
  const [q, setQ] = useState('');
  const { data, error, loading, refresh } = useAdminQuery(admin.orders);
  const orders = data ?? [];
  const queue = orders.filter((o) => o.pilot && (o.status === 'confirmed' || (o.status === 'ready' && !o.pilot.returnAssigned)));
  const list = (dispatch ? queue : orders.filter(FILTERS[filter])).filter((o) => matches(q, o.number, o.customerName, o.laundryName, o.driver.name));

  return (
    <Screen>
      <T v="display" accessibilityRole="header" style={{ marginTop: spacing.sm }}>
        Orders
      </T>
      <T c="textSecondary" style={{ marginTop: 2 }}>
        Every order on the platform, live.
      </T>
      <Gap h={spacing.lg} />
      <SearchBox value={q} onChange={setQ} placeholder="Order number, customer or laundry" />
      <Gap h={spacing.md} />
      <Segmented
        value={filter}
        onChange={(value) => { setDispatch(false); setFilter(value); }}
        options={[
          { value: 'all', label: 'All' },
          { value: 'active', label: 'Active', count: orders.filter(FILTERS.active).length },
          { value: 'issues', label: 'Issues', count: orders.filter(openIssue).length },
          { value: 'delivered', label: 'Done' },
          { value: 'cancelled', label: 'Closed' },
        ]}
      />
      <Gap h={spacing.md} />
      <Row><Chip label={`Needs a driver · ${queue.length}`} selected={dispatch} onPress={() => setDispatch(!dispatch)} /></Row>
      <Gap h={spacing.md} />
      {!data ? (
        <AdminState loading={loading} error={error} onRetry={refresh} />
      ) : list.length === 0 ? (
        <EmptyState icon="receipt-outline" title="No orders here" body={q ? 'Nothing matches your search.' : 'Orders in this group will appear here as they happen.'} />
      ) : (
        <View style={{ backgroundColor: colors.card, borderRadius: radius.xl, overflow: 'hidden' }}>
          {list.map((o, i) => (
            <Pressable
              key={o.id}
              onPress={() => router.push({ pathname: '/admin-order/[id]', params: { id: o.id } })}
              accessibilityRole="button"
              accessibilityLabel={`Order ${o.number}, ${o.customerName} at ${o.laundryName}, ${money(o.pricing.totalCents)}`}
              style={({ pressed }) => ({ padding: spacing.lg, gap: 6, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border, opacity: pressed ? 0.6 : 1 })}>
              <Row between>
                <T v="title">{o.number}</T>
                <T v="price">
                  {o.estimated ? '~' : ''}
                  {money(o.pricing.totalCents)}
                </T>
              </Row>
              <T v="small" c="textSecondary" numberOfLines={1}>
                {o.customerName} → {o.laundryName}
              </T>
              <Row between>
                <Row gap={6} style={{ flexWrap: 'wrap', flex: 1 }}>
                  <StatusBadge order={o} status={o.status} />
                  {openIssue(o) && <Badge label="Issue" tone="danger" icon="alert-circle" />}
                  {o.speed === 'express' && <Badge label="Express" tone="warning" />}
                </Row>
                <T v="caption" c="textTertiary">
                  {timeAgo(o.createdAt)}
                </T>
              </Row>
            </Pressable>
          ))}
        </View>
      )}
      <Gap h={spacing.huge} />
    </Screen>
  );
}
