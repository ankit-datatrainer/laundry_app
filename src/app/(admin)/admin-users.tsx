import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import { AdminState, SearchBox, matches } from '@/components/admin-ui';
import { Avatar, Badge, EmptyState, Gap, Row, Screen, Segmented, T } from '@/components/ui';
import { AdminUser, admin, useAdminQuery } from '@/lib/admin';
import { money } from '@/lib/format';
import { radius, spacing, useTheme } from '@/theme';

type Filter = 'customer' | 'partner' | 'admin' | 'suspended';
const FILTERS: Record<Filter, (u: AdminUser) => boolean> = {
  customer: (u) => u.role === 'customer',
  partner: (u) => u.role === 'partner',
  admin: (u) => u.role === 'admin',
  suspended: (u) => u.suspended,
};
const ROLE_LABEL = { customer: 'Customer', partner: 'Partner', admin: 'Admin' } as const;

export default function AdminUsers() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ filter?: string }>();
  const [filter, setFilter] = useState<Filter>((params.filter as Filter) in FILTERS ? (params.filter as Filter) : 'customer');
  const [q, setQ] = useState('');
  const { data, error, loading, refresh } = useAdminQuery(admin.users);
  const all = data ?? [];
  const list = all.filter(FILTERS[filter]).filter((u) => matches(q, u.name, u.email, u.phone));

  return (
    <Screen>
      <T v="display" accessibilityRole="header" style={{ marginTop: spacing.sm }}>
        Users
      </T>
      <T c="textSecondary" style={{ marginTop: 2 }}>
        Customers, laundry partners and admins.
      </T>
      <Gap h={spacing.lg} />
      <SearchBox value={q} onChange={setQ} placeholder="Name, email or phone" />
      <Gap h={spacing.md} />
      <Segmented
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'customer', label: 'Customers', count: all.filter(FILTERS.customer).length },
          { value: 'partner', label: 'Partners', count: all.filter(FILTERS.partner).length },
          { value: 'admin', label: 'Admins' },
          { value: 'suspended', label: 'Blocked', count: all.filter(FILTERS.suspended).length },
        ]}
      />
      <Gap h={spacing.md} />
      {!data ? (
        <AdminState loading={loading} error={error} onRetry={refresh} />
      ) : list.length === 0 ? (
        <EmptyState icon="people-outline" title="No accounts here" body={q ? 'Nothing matches your search.' : 'Accounts in this group will show up here.'} />
      ) : (
        <View style={{ backgroundColor: colors.card, borderRadius: radius.xl, overflow: 'hidden' }}>
          {list.map((u, i) => (
            <Pressable
              key={u.id}
              onPress={() => router.push({ pathname: '/admin-user/[id]', params: { id: u.id } })}
              accessibilityRole="button"
              accessibilityLabel={`${u.name || u.email}, ${ROLE_LABEL[u.role]}${u.suspended ? ', suspended' : ''}`}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border, opacity: pressed ? 0.6 : 1 })}>
              <Avatar name={u.name || u.email} size={44} tone={u.role === 'admin' ? 'ink' : u.role === 'partner' ? 'accent' : 'primary'} />
              <View style={{ flex: 1, gap: 2 }}>
                <Row gap={6}>
                  <T v="title" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {u.name || 'No name'}
                  </T>
                  {u.suspended && <Badge label="Suspended" tone="danger" />}
                </Row>
                <T v="small" c="textSecondary" numberOfLines={1}>
                  {u.email}
                </T>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <T v="smallBold">{u.role === 'customer' ? money(u.spentCents) : ROLE_LABEL[u.role]}</T>
                <T v="caption" c="textTertiary">
                  {u.role === 'customer' ? `${u.orders} ${u.orders === 1 ? 'order' : 'orders'}` : u.role === 'partner' ? 'Laundry owner' : 'Full access'}
                </T>
              </View>
            </Pressable>
          ))}
        </View>
      )}
      <Gap h={spacing.huge} />
    </Screen>
  );
}
