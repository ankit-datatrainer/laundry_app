import Constants from 'expo-constants';
import { router } from 'expo-router';
import React, { Children, ReactNode } from 'react';
import { View } from 'react-native';

import { confirm } from '@/components/overlays';
import { Avatar, Badge, Card, Divider, Icon, ListRow, Row, Screen, T, Tap } from '@/components/ui';
import { Brand, Business } from '@/config/brand';
import type { Href } from 'expo-router';
import { money, moneyShort } from '@/lib/format';
import { useApp, useCurrentUser, useUnreadCount } from '@/store';
import { radius, spacing, useTheme } from '@/theme';

function Group({ title, children }: { title: string; children: ReactNode }) {
  const rows = Children.toArray(children);
  return (
    <View style={{ marginTop: spacing.xxl }}>
      <T v="overline" c="textTertiary" style={{ marginBottom: spacing.sm, marginLeft: spacing.xs }} accessibilityRole="header">
        {title}
      </T>
      <Card style={{ paddingVertical: spacing.xs }}>
        {rows.map((row, i) => (
          <View key={i}>
            {i > 0 && <Divider />}
            {row}
          </View>
        ))}
      </Card>
    </View>
  );
}

export default function Account() {
  const { colors } = useTheme();
  const user = useCurrentUser();
  const unread = useUnreadCount();
  const signOut = useApp((s) => s.signOut);
  if (!user) return null;

  const legal = (doc: string) => () => router.push({ pathname: '/legal/[doc]', params: { doc } });

  const onSignOut = async () => {
    const yes = await confirm({ title: 'Sign out?', message: 'You can sign back in at any time. Your orders and saved details stay on your account.', confirmLabel: 'Sign out', icon: 'log-out-outline' });
    if (!yes) return;
    signOut();
    router.replace('/welcome');
  };

  const onPartner = async () => {
    const yes = await confirm({
      title: 'Open a partner account',
      message: `Laundry partner accounts are separate from customer accounts. You will be signed out of ${Brand.name} so you can register your laundry with a different email address.`,
      confirmLabel: 'Sign out and continue',
      icon: 'storefront-outline',
    });
    if (!yes) return;
    router.replace('/partner-signup');
    signOut();
  };

  const chevron = <Icon name="chevron-forward" size={18} color="textTertiary" />;

  return (
    <Screen>
      <T v="display" accessibilityRole="header" style={{ marginTop: spacing.sm }}>
        Account
      </T>

      <Card onPress={() => router.push('/edit-profile')} accessibilityLabel={`${user.name}, ${user.email}. Edit profile`} style={{ marginTop: spacing.xl }}>
        <Row gap={spacing.md}>
          <Avatar name={user.name} size={56} />
          <View style={{ flex: 1 }}>
            <T v="h3" numberOfLines={1}>
              {user.name}
            </T>
            <T v="small" c="textSecondary" numberOfLines={1}>
              {user.email}
            </T>
            {!!user.phone && (
              <T v="small" c="textSecondary">
                {user.phone}
              </T>
            )}
          </View>
          <Badge label="Edit" tone="primary" icon="create-outline" />
        </Row>
      </Card>

      <Tap
        onPress={() => router.push('/invite')}
        scaleTo={0.985}
        accessibilityLabel={`${money(user.creditCents)} in credit. Invite a friend and you both get ${moneyShort(Business.referralCreditCents)}`}
        style={{ marginTop: spacing.md, borderRadius: radius.xl, backgroundColor: colors.ink, padding: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="gift-outline" size={24} color="onAccent" />
        </View>
        <View style={{ flex: 1 }}>
          <T v="caption" c="onInk" style={{ opacity: 0.72 }}>
            {Brand.name.toUpperCase()} CREDIT
          </T>
          <T v="h1" c="onInk">
            {money(user.creditCents)}
          </T>
          <T v="small" c="onInk" style={{ opacity: 0.8 }}>
            Give {moneyShort(Business.referralCreditCents)}, get {moneyShort(Business.referralCreditCents)} when a friend orders
          </T>
        </View>
        <Icon name="arrow-forward" size={20} color="onInk" />
      </Tap>

      <Group title="Laundry">
        <ListRow icon="location-outline" title="Addresses" subtitle={user.addresses.length ? `${user.addresses.length} saved` : 'Add where we should pick up'} onPress={() => router.push('/addresses')} />
        <ListRow icon="card-outline" title="Payment methods" subtitle={user.payments.length ? `${user.payments.length} saved` : 'Add a card'} onPress={() => router.push('/payments')} />
        <ListRow icon="options-outline" title="Laundry preferences" subtitle="Detergent, temperature, folding" onPress={() => router.push('/care-preferences')} />
      </Group>

      <Group title="App">
        <ListRow
          icon="notifications-outline"
          title="Notifications"
          subtitle={unread ? `${unread} unread` : 'You are all caught up'}
          onPress={() => router.push('/notifications')}
          right={
            <Row gap={spacing.sm}>
              {unread > 0 && <Badge label={`${unread} new`} tone="danger" />}
              {chevron}
            </Row>
          }
        />
        <ListRow icon="settings-outline" title="Settings" subtitle="Appearance, alerts and privacy" onPress={() => router.push('/settings')} />
        <ListRow icon="help-buoy-outline" title="Help and support" subtitle="FAQs and contact" onPress={() => router.push('/help')} />
      </Group>

      <Group title="Policies">
        <ListRow icon="shield-checkmark-outline" title="Garment protection" subtitle={`Covered up to ${moneyShort(Business.damageCapCentsPerGarment)} per garment`} onPress={legal('protection')} />
        <ListRow icon="document-text-outline" title="Terms of Service" onPress={legal('terms')} />
        <ListRow icon="lock-closed-outline" title="Privacy Policy" onPress={legal('privacy')} />
        <ListRow icon="chatbubbles-outline" title="Community guidelines" onPress={legal('community')} />
      </Group>

      <Group title="More">
        <ListRow icon="car-outline" title="Drive with Crisply" subtitle="Apply, view trips and see earnings" onPress={() => router.push('/driver' as Href)} />
        <ListRow icon="storefront-outline" title="Become a laundry partner" subtitle="List your laundry and take orders" onPress={onPartner} />
        <ListRow icon="log-out-outline" title="Sign out" onPress={onSignOut} chevron={false} />
        <ListRow icon="trash-outline" title="Delete account" danger onPress={() => router.push('/delete-account')} />
      </Group>

      <T v="caption" c="textTertiary" center style={{ marginTop: spacing.xxl }}>
        {Brand.name} version {Constants.expoConfig?.version ?? '1.0.0'}
      </T>
    </Screen>
  );
}
