import React from 'react';
import { Platform, Share, View } from 'react-native';

import { toast } from '@/components/overlays';
import { Button, Card, Header, Icon, IconName, Row, Screen, T } from '@/components/ui';
import { Brand, Business } from '@/config/brand';
import { money, moneyShort } from '@/lib/format';
import { useCurrentUser } from '@/store';
import { fonts, radius, spacing, useTheme } from '@/theme';

const amount = moneyShort(Business.referralCreditCents);

const STEPS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'share-social-outline', title: 'Share your code', body: 'Send it to a friend who has not tried us yet.' },
  { icon: 'pricetag-outline', title: `They get ${amount} off`, body: 'Your friend enters the code when they create their account.' },
  { icon: 'gift-outline', title: `You get ${amount} in credit`, body: 'Added to your balance after their first order is delivered.' },
];

export default function Invite() {
  const { colors } = useTheme();
  const user = useCurrentUser();
  if (!user) return null;

  const message = `Laundry day, handled. Use my code ${user.referralCode} for ${amount} off your first ${Brand.name} order: ${Brand.website}`;

  const share = async () => {
    if (Platform.OS === 'web') return toast(`Your code is ${user.referralCode}`, 'info');
    try {
      await Share.share({ message });
    } catch {
      toast(`Your code is ${user.referralCode}`, 'info');
    }
  };

  return (
    <Screen header={<Header title="Invite friends" />} footer={<Button label="Share my code" icon="share-outline" onPress={share} />}>
      <View style={{ borderRadius: radius.xxl, backgroundColor: colors.ink, padding: spacing.xxl, marginTop: spacing.sm, overflow: 'hidden' }}>
        <View style={{ position: 'absolute', right: -30, top: -30, width: 150, height: 150, borderRadius: 75, backgroundColor: colors.accent, opacity: 0.16 }} />
        <View style={{ position: 'absolute', right: 40, bottom: -50, width: 110, height: 110, borderRadius: 55, borderWidth: 1.5, borderColor: colors.onInk, opacity: 0.14 }} />
        <View style={{ width: 52, height: 52, borderRadius: 18, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="gift-outline" size={26} color="onAccent" />
        </View>
        <T v="display" c="onInk" accessibilityRole="header" style={{ marginTop: spacing.lg }}>
          Give {amount},{'\n'}get {amount}
        </T>
        <T c="onInk" style={{ opacity: 0.8, marginTop: spacing.sm }}>
          Treat a friend to fresh laundry and earn credit toward your next order.
        </T>
      </View>

      <View
        accessible
        accessibilityLabel={`Your invite code is ${user.referralCode.split('').join(' ')}`}
        style={{ marginTop: spacing.lg, borderRadius: radius.xl, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.borderStrong, backgroundColor: colors.card, paddingVertical: spacing.xl, alignItems: 'center', gap: 6 }}>
        <T v="overline" c="textTertiary">
          Your invite code
        </T>
        <T c="text" selectable style={{ fontFamily: fonts.extrabold, fontSize: 30, lineHeight: 38, letterSpacing: 2 }}>
          {user.referralCode}
        </T>
        <T v="caption" c="textSecondary">
          Press and hold to copy
        </T>
      </View>

      <Card style={{ marginTop: spacing.md }}>
        <Row gap={spacing.md}>
          <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="wallet-outline" size={21} color="onPrimarySoft" />
          </View>
          <View style={{ flex: 1 }}>
            <T v="small" c="textSecondary">
              Your credit balance
            </T>
            <T v="h1">{money(user.creditCents)}</T>
          </View>
        </Row>
        <T v="small" c="textSecondary" style={{ marginTop: spacing.sm }}>
          {user.creditCents > 0 ? 'Credit is applied automatically at checkout.' : 'Credit you earn is applied automatically at checkout.'}
        </T>
      </Card>

      <T v="h2" accessibilityRole="header" style={{ marginTop: spacing.xxl, marginBottom: spacing.md }}>
        How it works
      </T>
      <Card style={{ gap: spacing.lg }}>
        {STEPS.map((s, i) => (
          <Row key={s.title} gap={spacing.md} center={false}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.muted, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={s.icon} size={19} />
            </View>
            <View style={{ flex: 1 }}>
              <T v="title">
                {i + 1}. {s.title}
              </T>
              <T v="small" c="textSecondary">
                {s.body}
              </T>
            </View>
          </Row>
        ))}
      </Card>

      <T v="caption" c="textTertiary" style={{ marginTop: spacing.lg }}>
        Credit has no cash value, cannot be transferred and applies to service charges, not tips. One reward per new customer. {Brand.name} may withhold credit for self-referrals or misuse.
      </T>
    </Screen>
  );
}
