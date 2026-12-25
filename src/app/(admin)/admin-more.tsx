import Constants from 'expo-constants';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { Group } from '@/components/admin-ui';
import { confirm } from '@/components/overlays';
import { Avatar, Badge, Card, Gap, ListRow, Row, Screen, T } from '@/components/ui';
import { admin, useAdminQuery } from '@/lib/admin';
import { useApp, useCurrentUser } from '@/store';
import { spacing } from '@/theme';

// New screen: the typed route list (.expo/types) only learns about it the next time `expo start` runs.
const PAYMENTS_HREF = '/admin-payments' as string as Href;

export default function AdminMore() {
  const me = useCurrentUser();
  const signOut = useApp((s) => s.signOut);
  const { data: reports } = useAdminQuery(admin.reportedReviews);
  const { data: payments } = useAdminQuery(admin.paymentSettings);
  const disputes = payments?.stats.disputes ?? 0;
  const legal = (doc: 'terms' | 'privacy' | 'partner' | 'community') => () => router.push({ pathname: '/legal/[doc]', params: { doc } });

  const logout = async () => {
    const yes = await confirm({ title: 'Sign out?', message: 'You will need your admin email and password to sign back in.', confirmLabel: 'Sign out', icon: 'log-out-outline' });
    if (!yes) return;
    if (router.canDismiss()) router.dismissAll();
    router.replace('/welcome');
    signOut();
  };

  return (
    <Screen>
      <T v="display" accessibilityRole="header" style={{ marginTop: spacing.sm }}>
        More
      </T>
      <Card style={{ marginTop: spacing.lg }}>
        <Row gap={spacing.md}>
          <Avatar name={me?.name || me?.email || 'Admin'} size={56} tone="ink" />
          <View style={{ flex: 1, gap: 2 }}>
            <T v="h3">{me?.name || 'Crisply admin'}</T>
            <T v="small" c="textSecondary">
              {me?.email}
            </T>
            <Badge label="Super admin" tone="accent" icon="shield-checkmark" />
          </View>
        </Row>
      </Card>

      <Group title="Operations">
        <ListRow icon="car-outline" title="Dispatch" subtitle="Driver applications, rates and payouts" onPress={() => router.push('/dispatch' as Href)} />
      </Group>
      <Group title="Money">
        <ListRow
          icon="card-outline"
          title="Payments"
          subtitle={payments?.connected ? `Stripe ${payments.mode === 'live' ? 'live' : 'test'} mode, cash on delivery and refunds` : 'Connect Stripe, cash on delivery and refunds'}
          onPress={() => router.push(PAYMENTS_HREF)}
          right={disputes > 0 ? <Badge label={`${disputes} ${disputes === 1 ? 'dispute' : 'disputes'}`} tone="danger" /> : undefined}
        />
      </Group>

      <Group title="Trust and safety">
        <ListRow
          icon="flag-outline"
          title="Review moderation"
          subtitle="Reported reviews waiting for a decision"
          onPress={() => router.push('/admin-moderation')}
          right={reports && reports.length > 0 ? <Badge label={String(reports.length)} tone="warning" /> : undefined}
        />
        <ListRow icon="alert-circle-outline" title="Issue reports" subtitle="Orders where a customer reported a problem" onPress={() => router.push({ pathname: '/admin-orders', params: { filter: 'issues' } })} />
        <ListRow icon="ban-outline" title="Suspended accounts" subtitle="People who cannot log in" onPress={() => router.push({ pathname: '/admin-users', params: { filter: 'suspended' } })} />
      </Group>

      <Group title="Growth">
        <ListRow icon="pricetags-outline" title="Promo codes" subtitle="Create, pause and review discounts" onPress={() => router.push('/admin-promos')} />
        <ListRow icon="shield-checkmark-outline" title="Laundries to verify" subtitle="New partners waiting for a check" onPress={() => router.push({ pathname: '/admin-laundries', params: { filter: 'unverified' } })} />
      </Group>

      <Group title="App">
        <ListRow icon="color-palette-outline" title="Appearance & settings" subtitle="Light or dark mode, notifications" onPress={() => router.push('/settings')} />
        <ListRow icon="help-buoy-outline" title="Help center" subtitle="What customers see in Help" onPress={() => router.push('/help')} />
        <ListRow icon="document-text-outline" title="Terms of Service" onPress={legal('terms')} />
        <ListRow icon="lock-closed-outline" title="Privacy Policy" onPress={legal('privacy')} />
        <ListRow icon="people-outline" title="Community Guidelines" onPress={legal('community')} />
        <ListRow icon="briefcase-outline" title="Partner Agreement" onPress={legal('partner')} />
      </Group>

      <Group>
        <ListRow icon="log-out-outline" title="Sign out" danger chevron={false} onPress={logout} />
      </Group>

      <T v="caption" c="textTertiary" center style={{ marginTop: spacing.xl }}>
        Crisply admin · version {Constants.expoConfig?.version ?? '1.0.0'}
        {'\n'}Signed in to your Supabase project. Every admin action is checked by the server.
      </T>
      <Gap h={spacing.huge} />
    </Screen>
  );
}
