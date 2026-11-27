import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { OrderCard } from '@/components/domain';
import { EmptyState, Gap, Screen, Segmented, T } from '@/components/ui';
import { isActive } from '@/lib/format';
import { useApp } from '@/store';
import { spacing } from '@/theme';

export default function Orders() {
  const orders = useApp((s) => s.orders);
  const laundries = useApp((s) => s.laundries);
  const userId = useApp((s) => s.currentUserId);
  const mine = useMemo(() => orders.filter((o) => o.customerId === userId).sort((a, b) => b.createdAt - a.createdAt), [orders, userId]);
  const active = mine.filter((o) => isActive(o.status));
  const past = mine.filter((o) => !isActive(o.status));
  const [tab, setTab] = useState<'active' | 'past'>(active.length ? 'active' : 'past');
  const list = tab === 'active' ? active : past;

  return (
    <Screen>
      <T v="display" accessibilityRole="header" style={{ marginTop: spacing.sm }}>
        Your orders
      </T>
      <Gap />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'active', label: 'In progress', count: active.length },
          { value: 'past', label: 'Past orders' },
        ]}
      />
      <Gap />
      {list.length === 0 ? (
        tab === 'active' ? (
          <EmptyState icon="basket-outline" title="Nothing in the wash" body="Book a pickup and we will collect, clean and return your laundry." action="Find a laundry" onAction={() => router.push('/home')} />
        ) : (
          <EmptyState icon="time-outline" title="No past orders yet" body="Completed and cancelled orders will show up here with their receipts." />
        )
      ) : (
        <View style={{ gap: spacing.md }}>
          {list.map((o) => (
            <OrderCard key={o.id} order={o} laundry={laundries.find((l) => l.id === o.laundryId)} />
          ))}
        </View>
      )}
      <Gap h={spacing.huge} />
    </Screen>
  );
}
