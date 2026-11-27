import { router } from 'expo-router';
import React, { Children, ReactNode } from 'react';
import { View } from 'react-native';

import { confirm, toast } from '@/components/overlays';
import { Card, Divider, Header, IconName, ListRow, OptionCard, Row, Screen, T, Toggle } from '@/components/ui';
import { Brand } from '@/config/brand';
import { cloudEnabled } from '@/lib/supabase';
import type { NotificationPrefs, ThemePref } from '@/lib/types';
import { useApp, useCurrentUser } from '@/store';
import { spacing } from '@/theme';

const THEMES: { value: ThemePref; title: string; subtitle: string; icon: IconName }[] = [
  { value: 'system', title: 'Match device', subtitle: 'Follows your phone settings', icon: 'phone-portrait-outline' },
  { value: 'light', title: 'Light', subtitle: 'Bright, warm linen background', icon: 'sunny-outline' },
  { value: 'dark', title: 'Dark', subtitle: 'Easier on the eyes at night', icon: 'moon-outline' },
];

const ALERTS: { key: keyof NotificationPrefs; title: string; body: string }[] = [
  { key: 'orderUpdates', title: 'Order updates', body: 'Pickup, weigh-in, ready and delivery alerts for your orders.' },
  { key: 'reminders', title: 'Reminders', body: 'A heads-up before your pickup or delivery window starts.' },
  { key: 'promotions', title: 'Offers and news', body: 'Occasional discounts and new laundries near you.' },
  { key: 'sms', title: 'Marketing text messages', body: `Offers from ${Brand.name} by SMS. Message and data rates may apply. Reply STOP at any time to opt out. Consent is not a condition of purchase.` },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ marginTop: spacing.xxl }}>
      <T v="h2" accessibilityRole="header" style={{ marginBottom: spacing.md }}>
        {title}
      </T>
      {children}
    </View>
  );
}

function Rows({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children);
  return (
    <Card style={{ paddingVertical: spacing.xs }}>
      {rows.map((row, i) => (
        <View key={i}>
          {i > 0 && <Divider />}
          {row}
        </View>
      ))}
    </Card>
  );
}

export default function Settings() {
  const user = useCurrentUser();
  const themePref = useApp((s) => s.themePref);
  const setThemePref = useApp((s) => s.setThemePref);
  const setNotifPrefs = useApp((s) => s.setNotifPrefs);
  const resetDemoData = useApp((s) => s.resetDemoData);

  const doNotSell = () =>
    confirm({
      title: 'Do Not Sell or Share My Personal Information',
      message: `${Brand.name} does not sell your personal information and does not share it for cross-context behavioural advertising, so there is nothing you need to opt out of. Your details go only to the laundry and driver handling your order. Questions? Write to ${Brand.privacyEmail}.`,
      confirmLabel: 'Got it',
      cancelLabel: null,
      icon: 'hand-left-outline',
    });

  const reset = async () => {
    const yes = await confirm({
      title: 'Reset demo data?',
      message: 'This restores the sample laundries, orders and demo accounts, and removes every account and order created on this device. You will be signed out.',
      confirmLabel: 'Reset everything',
      destructive: true,
      icon: 'refresh-outline',
    });
    if (!yes) return;
    if (router.canDismiss()) router.dismissAll();
    router.replace('/welcome');
    resetDemoData();
    toast('Demo data restored', 'info');
  };

  return (
    <Screen header={<Header title="Settings" />}>
      <Section title="Appearance">
        <View style={{ gap: spacing.sm }} accessibilityRole="radiogroup" accessibilityLabel="Appearance">
          {THEMES.map((t) => (
            <OptionCard key={t.value} title={t.title} subtitle={t.subtitle} icon={t.icon} selected={themePref === t.value} onPress={() => setThemePref(t.value)} />
          ))}
        </View>
      </Section>

      {user && (
        <Section title="Notifications">
          <Rows>
            {ALERTS.map((a) => (
              <Row key={a.key} between gap={spacing.md} style={{ paddingVertical: spacing.md }}>
                <View style={{ flex: 1 }}>
                  <T v="title">{a.title}</T>
                  <T v="small" c="textSecondary">
                    {a.body}
                  </T>
                </View>
                <Toggle value={user.notifPrefs[a.key]} onChange={(v) => setNotifPrefs({ ...user.notifPrefs, [a.key]: v })} label={a.title} />
              </Row>
            ))}
          </Rows>
          <T v="caption" c="textTertiary" style={{ marginTop: spacing.sm }}>
            Messages about an active order, such as a driver arriving, are always shown in your in-app inbox.
          </T>
        </Section>
      )}

      <Section title="Privacy">
        <Rows>
          <ListRow icon="lock-closed-outline" title="Privacy Policy" subtitle="What we collect and why" onPress={() => router.push({ pathname: '/legal/[doc]', params: { doc: 'privacy' } })} />
          <ListRow icon="hand-left-outline" title="Do Not Sell or Share My Personal Information" subtitle="Your California privacy choices" onPress={doNotSell} />
          {user && <ListRow icon="trash-outline" title="Delete account" subtitle="Permanently remove your account and data" danger onPress={() => router.push('/delete-account')} />}
        </Rows>
      </Section>

      {cloudEnabled ? (
        <T v="caption" c="textTertiary" style={{ marginTop: spacing.xl }}>
          Your account and orders are stored securely in the cloud and stay in sync across your devices.
        </T>
      ) : (
        <Section title="Demo">
          <Rows>
            <ListRow icon="refresh-outline" title="Reset demo data" subtitle="Restore the sample content and sign out" danger onPress={reset} />
          </Rows>
          <T v="caption" c="textTertiary" style={{ marginTop: spacing.sm }}>
            Offline demo mode: everything is stored on this device. Add Supabase keys to .env to use a real database.
          </T>
        </Section>
      )}
    </Screen>
  );
}
