import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { toast } from '@/components/overlays';
import { Button, Card, Divider, EmptyState, Header, Icon, IconName, Row, Screen, T, Tap } from '@/components/ui';
import { timeAgo, toDateKey } from '@/lib/format';
import type { AppNotification } from '@/lib/types';
import { useApp, useCurrentUser } from '@/store';
import { spacing, useTheme } from '@/theme';

const KIND: Record<AppNotification['kind'], { icon: IconName; label: string }> = {
  order: { icon: 'cube-outline', label: 'Order update' },
  promo: { icon: 'pricetag-outline', label: 'Offer' },
  system: { icon: 'information-circle-outline', label: 'Account' },
  partner: { icon: 'storefront-outline', label: 'Laundry' },
};

export default function Notifications() {
  const { colors } = useTheme();
  const user = useCurrentUser();
  const all = useApp((s) => s.notifications);
  const orders = useApp((s) => s.orders);
  const markRead = useApp((s) => s.markNotificationRead);
  const markAll = useApp((s) => s.markAllNotificationsRead);
  if (!user) return null;

  const mine = all.filter((n) => n.userId === user.id).sort((a, b) => b.at - a.at);
  const unread = mine.filter((n) => !n.read).length;
  const todayKey = toDateKey(new Date());
  const today = mine.filter((n) => toDateKey(new Date(n.at)) === todayKey);
  const earlier = mine.filter((n) => toDateKey(new Date(n.at)) !== todayKey);

  const open = (n: AppNotification) => {
    if (!n.read) markRead(n.id);
    if (!n.orderId) return;
    if (!orders.some((o) => o.id === n.orderId)) return toast('This order is no longer available', 'info');
    if (user.role === 'partner') router.push({ pathname: '/job/[id]', params: { id: n.orderId } });
    else router.push({ pathname: '/order/[id]', params: { id: n.orderId } });
  };

  const section = (title: string, items: AppNotification[]) =>
    items.length > 0 && (
      <View style={{ marginTop: spacing.xl }}>
        <T v="overline" c="textTertiary" accessibilityRole="header" style={{ marginBottom: spacing.sm, marginLeft: spacing.xs }}>
          {title}
        </T>
        <Card padded={false}>
          {items.map((n, i) => {
            const k = KIND[n.kind];
            return (
              <View key={n.id}>
                {i > 0 && <Divider style={{ marginLeft: 72 }} />}
                <Tap
                  onPress={() => open(n)}
                  scaleTo={0.99}
                  feedback={n.orderId ? 'tap' : false}
                  accessibilityLabel={`${n.read ? '' : 'Unread. '}${k.label}. ${n.title}. ${n.body}. ${timeAgo(n.at)}${n.orderId ? '. Opens the order' : ''}`}
                  style={{ flexDirection: 'row', gap: spacing.md, padding: spacing.lg, alignItems: 'flex-start' }}>
                  <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: n.read ? colors.muted : colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={k.icon} size={19} color={n.read ? 'textSecondary' : 'onPrimarySoft'} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Row between gap={spacing.sm}>
                      <T v={n.read ? 'bodyMedium' : 'bodyBold'} style={{ flex: 1 }} numberOfLines={2}>
                        {n.title}
                      </T>
                      <T v="caption" c="textTertiary">
                        {timeAgo(n.at)}
                      </T>
                    </Row>
                    <T v="small" c="textSecondary">
                      {n.body}
                    </T>
                    {!n.read && (
                      <Row gap={6} style={{ marginTop: 4 }}>
                        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary }} />
                        <T v="caption" c="primary">
                          New
                        </T>
                      </Row>
                    )}
                  </View>
                  {!!n.orderId && <Icon name="chevron-forward" size={16} color="textTertiary" />}
                </Tap>
              </View>
            );
          })}
        </Card>
      </View>
    );

  return (
    <Screen
      header={
        <Header
          title="Notifications"
          subtitle={unread ? `${unread} unread` : undefined}
          right={unread > 0 ? <Button label="Mark all read" variant="ghost" size="sm" full={false} onPress={() => (markAll(), toast('All caught up'))} /> : undefined}
        />
      }>
      {mine.length === 0 ? (
        <EmptyState icon="notifications-outline" title="Nothing here yet" body="Order updates, weigh-in totals and offers will show up here as they happen." />
      ) : (
        <>
          {section('Today', today)}
          {section('Earlier', earlier)}
        </>
      )}
    </Screen>
  );
}
