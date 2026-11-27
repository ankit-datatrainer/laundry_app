import React, { useState } from 'react';
import { View } from 'react-native';

import { OrderCard } from '@/components/domain';
import { EmptyState, IconName, Screen, Segmented, T } from '@/components/ui';
import type { Order, OrderStatus } from '@/lib/types';
import { useApp, useCurrentUser } from '@/store';
import { spacing } from '@/theme';

type Filter = 'new' | 'active' | 'ready' | 'done';

const GROUPS: Record<Filter, OrderStatus[]> = {
  new: ['placed'],
  active: ['confirmed', 'driver_to_pickup', 'picked_up', 'processing', 'out_for_delivery'],
  ready: ['ready'],
  done: ['delivered', 'cancelled', 'declined'],
};

const EMPTY: Record<Filter, { icon: IconName; title: string; body: string }> = {
  new: { icon: 'mail-open-outline', title: 'No new requests', body: 'When a customer books your laundry, the request lands here for you to accept or decline.' },
  active: { icon: 'water-outline', title: 'Nothing in progress', body: 'Orders you have accepted stay here from pickup until they are ready, and again while out for delivery.' },
  ready: { icon: 'sparkles-outline', title: 'Nothing waiting to go out', body: 'Orders you mark as ready appear here until a driver takes them back to the customer.' },
  done: { icon: 'checkmark-done-outline', title: 'No completed orders yet', body: 'Delivered, cancelled and declined orders are kept here for your records.' },
};

const lastAt = (o: Order) => o.timeline[o.timeline.length - 1]?.at ?? o.createdAt;

export default function Jobs() {
  const user = useCurrentUser();
  const allOrders = useApp((s) => s.orders);
  const [filter, setFilter] = useState<Filter>('new');

  const orders = allOrders.filter((o) => o.laundryId === user?.laundryId);
  const by = (f: Filter) => orders.filter((o) => GROUPS[f].includes(o.status));
  const list = by(filter).sort((a, b) => (filter === 'done' ? lastAt(b) - lastAt(a) : a.createdAt - b.createdAt));
  const empty = EMPTY[filter];

  return (
    <Screen>
      <T v="display" accessibilityRole="header" style={{ marginTop: spacing.sm }}>
        Orders
      </T>
      <T c="textSecondary" style={{ marginTop: 4, marginBottom: spacing.lg }}>
        {filter === 'done' ? 'Most recent first.' : 'Oldest first, so nothing gets left behind.'}
      </T>
      <Segmented
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'new', label: 'New', count: by('new').length },
          { value: 'active', label: 'Active', count: by('active').length },
          { value: 'ready', label: 'Ready', count: by('ready').length },
          { value: 'done', label: 'Done' },
        ]}
      />
      {list.length ? (
        <View style={{ gap: spacing.md, marginTop: spacing.lg }}>
          {list.map((o) => (
            <OrderCard key={o.id} order={o} partner />
          ))}
        </View>
      ) : (
        <EmptyState icon={empty.icon} title={empty.title} body={empty.body} />
      )}
    </Screen>
  );
}
