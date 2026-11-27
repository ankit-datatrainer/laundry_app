import { router } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { confirm, toast } from '@/components/overlays';
import { Button, Card, Field, Header, Icon, IconName, Notice, Row, Screen, T, goBack } from '@/components/ui';
import { Brand } from '@/config/brand';
import { isActive } from '@/lib/format';
import { useApp, useCurrentUser } from '@/store';
import { spacing, useTheme } from '@/theme';

function Line({ icon, text, tone }: { icon: IconName; text: string; tone: 'danger' | 'textSecondary' }) {
  return (
    <Row gap={spacing.md} center={false}>
      <Icon name={icon} size={18} color={tone} />
      <T c="textSecondary" style={{ flex: 1 }}>
        {text}
      </T>
    </Row>
  );
}

export default function DeleteAccount() {
  const { colors } = useTheme();
  const user = useCurrentUser();
  const orders = useApp((s) => s.orders);
  const laundries = useApp((s) => s.laundries);
  const deleteAccount = useApp((s) => s.deleteAccount);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  const isPartner = user.role === 'partner';
  const laundry = isPartner ? laundries.find((l) => l.id === user.laundryId) : undefined;
  const activeAsCustomer = orders.filter((o) => o.customerId === user.id && isActive(o.status)).length;
  const openAtLaundry = isPartner ? orders.filter((o) => o.laundryId === user.laundryId && isActive(o.status)).length : 0;
  const blocked = activeAsCustomer > 0;
  const matches = typed.trim().toUpperCase() === 'DELETE';

  const removed: string[] = isPartner
    ? [
        'Your name, email, mobile number and password',
        `${laundry?.name ?? 'Your laundry'}'s listing, services, prices and hours`,
        'Reviews of your laundry and your replies to them',
        'Your notifications and app preferences on this device',
      ]
    : ['Your name, email, mobile number and password', 'Saved addresses and delivery instructions', 'Saved payment methods', 'Laundry preferences, saved laundries and unused credit', 'Reviews you have written and your notifications'];

  const kept: string[] = isPartner
    ? ['Records of completed orders are removed with your listing. Customers keep their own receipts.', 'Payout and tax records that the law requires us to keep, with your personal details removed where possible.']
    : ['Order records, with your name, phone number and street address removed, because tax and accounting laws require laundries to keep them.', 'Nothing that can be used to identify or contact you.'];

  const run = async () => {
    const yes = await confirm({
      title: 'Delete your account for good?',
      message: isPartner ? `Your account and the ${laundry?.name ?? 'laundry'} listing will be removed immediately. This cannot be undone.` : 'Your account and personal data will be removed immediately. This cannot be undone.',
      confirmLabel: 'Delete my account',
      cancelLabel: 'Keep my account',
      destructive: true,
      icon: 'warning-outline',
    });
    if (!yes) return;
    setBusy(true);
    const res = await deleteAccount();
    if (!res.ok) {
      setBusy(false);
      toast(res.error, 'error');
      return;
    }
    if (router.canDismiss()) router.dismissAll();
    router.replace('/welcome');
    toast('Your account has been deleted', 'info');
  };

  return (
    <Screen
      keyboard
      header={<Header title="Delete account" />}
      footer={
        <View style={{ gap: spacing.sm }}>
          <Button label="Delete my account" variant="danger" icon="trash-outline" onPress={run} disabled={blocked || !matches} loading={busy} />
          <Button label="Keep my account" variant="secondary" size="md" onPress={() => goBack()} />
        </View>
      }>
      <View style={{ width: 60, height: 60, borderRadius: 20, backgroundColor: colors.dangerSoft, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm }}>
        <Icon name="trash-outline" size={28} color="danger" />
      </View>
      <T v="display" accessibilityRole="header" style={{ marginTop: spacing.lg }}>
        Delete your {Brand.name} account
      </T>
      <T c="textSecondary" style={{ marginTop: spacing.sm }}>
        Deleting your account is permanent and takes effect straight away. Signed in as {user.email}.
      </T>

      {blocked && (
        <View style={{ marginTop: spacing.lg }}>
          <Notice
            tone="warning"
            icon="time-outline"
            title={`You have ${activeAsCustomer} order${activeAsCustomer === 1 ? '' : 's'} in progress`}
            text="So that your laundry gets back to you, an account cannot be deleted while an order is active. Wait for delivery or cancel the order from the Orders tab, then come back here."
          />
        </View>
      )}
      {isPartner && (
        <View style={{ marginTop: spacing.lg }}>
          <Notice
            tone="danger"
            icon="storefront-outline"
            title="Your laundry listing will be removed"
            text={
              openAtLaundry
                ? `${laundry?.name ?? 'Your laundry'} has ${openAtLaundry} open order${openAtLaundry === 1 ? '' : 's'}. Please complete or decline them first: deleting now removes them and leaves those customers without their order.`
                : `${laundry?.name ?? 'Your laundry'} will disappear from search and customers will no longer be able to book it.`
            }
          />
        </View>
      )}

      <Card style={{ marginTop: spacing.lg, gap: spacing.md }}>
        <T v="h3" accessibilityRole="header">
          What is deleted
        </T>
        {removed.map((r) => (
          <Line key={r} icon="close-circle-outline" tone="danger" text={r} />
        ))}
      </Card>

      <Card style={{ marginTop: spacing.md, gap: spacing.md }}>
        <T v="h3" accessibilityRole="header">
          What we keep
        </T>
        {kept.map((r) => (
          <Line key={r} icon="document-lock-outline" tone="textSecondary" text={r} />
        ))}
      </Card>

      <View style={{ marginTop: spacing.xl }}>
        <Field
          label="Type DELETE to confirm"
          value={typed}
          onChangeText={setTyped}
          placeholder="DELETE"
          autoCapitalize="characters"
          autoCorrect={false}
          editable={!blocked}
          hint={blocked ? 'Available once your active orders are finished.' : 'This helps prevent deleting your account by accident.'}
        />
      </View>

      <T v="small" c="textTertiary" style={{ marginTop: spacing.lg }} selectable>
        You can also request deletion without the app at {Brand.accountDeletionUrl}. Read more in our Privacy Policy, or write to {Brand.privacyEmail}.
      </T>
      <Button label="Read the Privacy Policy" variant="ghost" size="md" full={false} onPress={() => router.push({ pathname: '/legal/[doc]', params: { doc: 'privacy' } })} style={{ marginTop: spacing.xs, paddingHorizontal: 0 }} />
    </Screen>
  );
}
