import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { Cover } from '@/components/Cover';
import { confirm } from '@/components/overlays';
import { Avatar, Badge, Card, Divider, EmptyState, ListRow, RatingInline, Row, Screen, T } from '@/components/ui';
import { Brand } from '@/config/brand';
import { isOpenNow } from '@/lib/pricing';
import { useApp, useCurrentUser, useLaundry, useUnreadCount } from '@/store';
import { spacing } from '@/theme';

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const rows = React.Children.toArray(children);
  return (
    <View style={{ marginTop: spacing.xxl }}>
      <T v="overline" c="textSecondary" accessibilityRole="header" style={{ marginBottom: spacing.sm, marginLeft: spacing.xs }}>
        {title}
      </T>
      <Card style={{ paddingVertical: spacing.xs }}>
        {rows.map((r, i) => (
          <View key={i}>
            {i > 0 && <Divider style={{ marginLeft: 40 + spacing.md }} />}
            {r}
          </View>
        ))}
      </Card>
    </View>
  );
}

export default function Store() {
  const user = useCurrentUser();
  const laundry = useLaundry(user?.laundryId);
  const signOut = useApp((s) => s.signOut);
  const unread = useUnreadCount();
  const reviewTotal = useApp((s) => s.reviews.filter((r) => r.laundryId === user?.laundryId && !r.reply).length);

  const leave = async () => {
    const yes = await confirm({ title: 'Sign out?', message: 'You will stop getting new order alerts on this device until you sign in again.', confirmLabel: 'Sign out', icon: 'log-out-outline' });
    if (!yes) return;
    signOut();
    router.replace('/welcome');
  };

  const legal = (doc: 'terms' | 'privacy' | 'partner') => () => router.push({ pathname: '/legal/[doc]', params: { doc } });

  if (!user) return null;

  return (
    <Screen>
      <T v="display" accessibilityRole="header" style={{ marginTop: spacing.sm, marginBottom: spacing.lg }}>
        Store
      </T>

      {laundry ? (
        <Card padded={false} style={{ overflow: 'hidden' }}>
          <Cover cover={laundry.cover} height={132} rounded={0}>
            <View style={{ position: 'absolute', top: spacing.md, left: spacing.md, flexDirection: 'row', gap: 6 }}>
              <Badge label={!laundry.acceptingOrders ? 'Paused' : isOpenNow(laundry.hours) ? 'Open now' : 'Closed now'} tone={laundry.acceptingOrders && isOpenNow(laundry.hours) ? 'accent' : 'neutral'} />
              {laundry.eco && <Badge label="Eco" tone="success" icon="leaf" />}
            </View>
          </Cover>
          <View style={{ padding: spacing.lg, gap: 4 }}>
            <Row between gap={spacing.md}>
              <T v="h2" numberOfLines={1} style={{ flex: 1 }}>
                {laundry.name}
              </T>
              <RatingInline rating={laundry.rating} count={laundry.reviewCount} />
            </Row>
            <T v="small" c="textSecondary" numberOfLines={2}>
              {laundry.tagline}
            </T>
            <T v="small" c="textTertiary">
              {laundry.address}, {laundry.city}, {laundry.state} {laundry.zip}
            </T>
          </View>
        </Card>
      ) : (
        <EmptyState icon="storefront-outline" title="No laundry on this account" body="We could not find a laundry linked to this account." />
      )}

      <Card style={{ marginTop: spacing.md }}>
        <Row gap={spacing.md}>
          <Avatar name={user.name} tone="ink" />
          <View style={{ flex: 1 }}>
            <T v="title" numberOfLines={1}>
              {user.name}
            </T>
            <T v="small" c="textSecondary" numberOfLines={1}>
              {user.email}
            </T>
          </View>
          <Badge label="Owner" tone="primary" icon="key-outline" />
        </Row>
      </Card>

      {laundry && (
        <Group title="Your laundry">
          <ListRow icon="create-outline" title="Store profile" subtitle="Name, description, delivery and fees" onPress={() => router.push('/store-profile')} />
          <ListRow icon="time-outline" title="Opening hours" subtitle="When customers can book pickups" onPress={() => router.push('/store-hours')} />
          <ListRow icon="star-outline" title="Reviews" subtitle={reviewTotal ? `${reviewTotal} waiting for a reply` : 'Read and reply to customers'} onPress={() => router.push('/store-reviews')} />
        </Group>
      )}

      <Group title="Account">
        <ListRow icon="notifications-outline" title="Notifications" subtitle={unread ? `${unread} unread` : 'Order alerts and updates'} onPress={() => router.push('/notifications')} />
        <ListRow icon="settings-outline" title="Settings" subtitle="Appearance and notifications" onPress={() => router.push('/settings')} />
        <ListRow icon="help-buoy-outline" title="Help and support" subtitle={Brand.partnerEmail} onPress={() => router.push('/help')} />
      </Group>

      <Group title="Legal">
        <ListRow icon="briefcase-outline" title="Partner Agreement" onPress={legal('partner')} />
        <ListRow icon="document-text-outline" title="Terms of Service" onPress={legal('terms')} />
        <ListRow icon="lock-closed-outline" title="Privacy Policy" onPress={legal('privacy')} />
      </Group>

      <Group title="Session">
        <ListRow icon="log-out-outline" title="Sign out" onPress={leave} chevron={false} />
        <ListRow icon="trash-outline" title="Delete account" subtitle="Permanently remove your account and listing" danger onPress={() => router.push('/delete-account')} />
      </Group>

      <T v="caption" c="textTertiary" center style={{ marginTop: spacing.xxl }}>
        {Brand.name} for Partners · Version 1.0.0
      </T>
    </Screen>
  );
}
