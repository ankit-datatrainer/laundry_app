import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';

import { AppTabBar } from '@/components/domain';
import type { IconName } from '@/components/ui';
import { useCurrentUser } from '@/store';

const ICONS: Record<string, [IconName, IconName]> = {
  admin: ['grid', 'grid-outline'],
  'admin-orders': ['receipt', 'receipt-outline'],
  'admin-laundries': ['storefront', 'storefront-outline'],
  'admin-users': ['people', 'people-outline'],
  'admin-more': ['ellipsis-horizontal-circle', 'ellipsis-horizontal-circle-outline'],
};

export default function AdminTabs() {
  const user = useCurrentUser();
  if (!user) return <Redirect href="/welcome" />;
  if (user.role === 'customer') return <Redirect href="/home" />;
  if (user.role === 'partner') return <Redirect href="/dashboard" />;
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(p) => <AppTabBar {...p} icons={ICONS} />}>
      <Tabs.Screen name="admin" options={{ title: 'Overview' }} />
      <Tabs.Screen name="admin-orders" options={{ title: 'Orders' }} />
      <Tabs.Screen name="admin-laundries" options={{ title: 'Laundries' }} />
      <Tabs.Screen name="admin-users" options={{ title: 'Users' }} />
      <Tabs.Screen name="admin-more" options={{ title: 'More' }} />
    </Tabs>
  );
}
