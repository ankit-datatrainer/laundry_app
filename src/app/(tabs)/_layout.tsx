import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';

import { AppTabBar } from '@/components/domain';
import type { IconName } from '@/components/ui';
import { isActive } from '@/lib/format';
import { useApp, useCurrentUser } from '@/store';

const ICONS: Record<string, [IconName, IconName]> = {
  home: ['home', 'home-outline'],
  orders: ['receipt', 'receipt-outline'],
  saved: ['heart', 'heart-outline'],
  account: ['person', 'person-outline'],
};

export default function CustomerTabs() {
  const user = useCurrentUser();
  const activeCount = useApp((s) => s.orders.filter((o) => o.customerId === s.currentUserId && isActive(o.status)).length);
  if (!user) return <Redirect href="/welcome" />;
  if (user.role === 'partner') return <Redirect href="/dashboard" />;
  if (user.role === 'admin') return <Redirect href="/admin" />;
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(p) => <AppTabBar {...p} icons={ICONS} />}>
      <Tabs.Screen name="home" options={{ title: 'Home' }} />
      <Tabs.Screen name="orders" options={{ title: 'Orders', tabBarBadge: activeCount || undefined }} />
      <Tabs.Screen name="saved" options={{ title: 'Saved' }} />
      <Tabs.Screen name="account" options={{ title: 'Account' }} />
    </Tabs>
  );
}
