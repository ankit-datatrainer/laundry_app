import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';

import { AppTabBar } from '@/components/domain';
import type { IconName } from '@/components/ui';
import { useApp, useCurrentUser } from '@/store';

const ICONS: Record<string, [IconName, IconName]> = {
  dashboard: ['grid', 'grid-outline'],
  jobs: ['file-tray-full', 'file-tray-full-outline'],
  menu: ['pricetags', 'pricetags-outline'],
  earnings: ['stats-chart', 'stats-chart-outline'],
  store: ['storefront', 'storefront-outline'],
};

export default function PartnerTabs() {
  const user = useCurrentUser();
  const newCount = useApp((s) => {
    const me = s.users.find((u) => u.id === s.currentUserId);
    return s.orders.filter((o) => o.laundryId === me?.laundryId && o.status === 'placed').length;
  });
  if (!user) return <Redirect href="/welcome" />;
  if (user.role !== 'partner') return <Redirect href={user.role === 'admin' ? '/admin' : '/home'} />;
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(p) => <AppTabBar {...p} icons={ICONS} />}>
      <Tabs.Screen name="dashboard" options={{ title: 'Today' }} />
      <Tabs.Screen name="jobs" options={{ title: 'Orders', tabBarBadge: newCount || undefined }} />
      <Tabs.Screen name="menu" options={{ title: 'Services' }} />
      <Tabs.Screen name="earnings" options={{ title: 'Earnings' }} />
      <Tabs.Screen name="store" options={{ title: 'Store' }} />
    </Tabs>
  );
}
