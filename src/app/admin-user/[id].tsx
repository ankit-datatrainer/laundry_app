import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';

import { AdminState, KV, MiniStat } from '@/components/admin-ui';
import { StatusBadge } from '@/components/domain';
import { Sheet, confirm, toast } from '@/components/overlays';
import { Avatar, Badge, Button, Card, Chip, Divider, EmptyState, Field, Gap, Header, Notice, Row, Screen, SectionTitle, T } from '@/components/ui';
import { admin, runAdmin, useAdminQuery } from '@/lib/admin';
import { fullDate, money, timeAgo } from '@/lib/format';
import { useCurrentUser } from '@/store';
import { radius, spacing, useTheme } from '@/theme';

const AMOUNTS = [500, 1000, 2500];
const ROLE_LABEL = { customer: 'Customer', partner: 'Laundry partner', admin: 'Super admin' } as const;

export default function AdminUserDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const me = useCurrentUser();
  const users = useAdminQuery(admin.users);
  const orders = useAdminQuery(admin.orders);
  const user = users.data?.find((u) => u.id === id);
  const [creditOpen, setCreditOpen] = useState(false);
  const [amount, setAmount] = useState(1000);
  const [custom, setCustom] = useState('');
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!users.data || !user)
    return (
      <Screen header={<Header title="Account" />}>
        {!users.data ? <AdminState loading={users.loading} error={users.error} onRetry={users.refresh} /> : <EmptyState icon="person-outline" title="Account not found" body="It may have been deleted." />}
      </Screen>
    );

  const mine = (orders.data ?? []).filter((o) => o.customerId === user.id);
  const cents = custom ? Math.round(Number(custom) * 100) : amount;
  const canSuspend = user.role !== 'admin' && user.id !== me?.id;

  const giveCredit = async () => {
    if (!Number.isFinite(cents) || cents < 1 || cents > 50000) return setFormError('Choose an amount between $0.01 and $500.');
    setBusy(true);
    const err = await runAdmin(() => admin.grantCredit(user.id, cents, reason));
    setBusy(false);
    if (err) return setFormError(err);
    setCreditOpen(false);
    setCustom('');
    setReason('');
    toast(`${money(cents)} credit sent to ${user.name.split(' ')[0] || 'the customer'}`);
    void users.refresh();
  };

  const toggleSuspend = async () => {
    const suspend = !user.suspended;
    const yes = await confirm({
      title: suspend ? `Suspend ${user.name || user.email}?` : `Restore ${user.name || user.email}?`,
      message: suspend
        ? `They will be signed out and unable to log in or place orders.${user.role === 'partner' ? ' Their laundry listing is hidden too.' : ''} You can restore the account at any time.`
        : 'They will be able to log in and use Crisply again.',
      confirmLabel: suspend ? 'Suspend account' : 'Restore account',
      destructive: suspend,
      icon: suspend ? 'ban-outline' : 'refresh-outline',
    });
    if (!yes) return;
    setBusy(true);
    const err = await runAdmin(() => admin.setUserSuspended(user.id, suspend));
    setBusy(false);
    if (err) return toast(err, 'error');
    toast(suspend ? 'Account suspended' : 'Account restored');
    void users.refresh();
  };

  return (
    <Screen header={<Header title="Account" subtitle={ROLE_LABEL[user.role]} />}>
      <Card style={{ alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl }}>
        <Avatar name={user.name || user.email} size={72} tone={user.role === 'admin' ? 'ink' : user.role === 'partner' ? 'accent' : 'primary'} />
        <T v="h1" center>
          {user.name || 'No name'}
        </T>
        <T c="textSecondary" center>
          {user.email}
        </T>
        <Row gap={6}>
          <Badge label={ROLE_LABEL[user.role]} tone={user.role === 'admin' ? 'accent' : 'primary'} />
          {user.suspended ? <Badge label="Suspended" tone="danger" icon="ban" /> : <Badge label="Active" tone="success" />}
        </Row>
      </Card>

      {user.suspended && (
        <View style={{ marginTop: spacing.md }}>
          <Notice tone="danger" icon="ban-outline" text="This account cannot log in or place orders until it is restored." />
        </View>
      )}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.lg }}>
        <MiniStat icon="wallet-outline" label="Credit balance" value={money(user.creditCents)} />
        <MiniStat icon="receipt-outline" label="Orders placed" value={String(user.orders)} />
        <MiniStat icon="cash-outline" label="Spent (delivered)" value={money(user.spentCents)} />
        <MiniStat icon="time-outline" label="Last order" value={user.lastOrderAt ? timeAgo(user.lastOrderAt) : 'Never'} />
      </View>

      <SectionTitle title="Details" />
      <Card>
        <KV label="Phone" value={user.phone || 'Not provided'} />
        <Divider />
        <KV label="Joined" value={fullDate(user.createdAt)} />
        <Divider />
        <KV label="Invite code" value={user.referralCode || '—'} />
        <Divider />
        <KV label="Account ID" value={user.id.slice(0, 8)} tone="textSecondary" />
      </Card>

      <View style={{ gap: spacing.sm, marginTop: spacing.xl }}>
        {user.role === 'customer' && <Button label="Give credit" variant="ink" icon="gift-outline" onPress={() => (setFormError(''), setCreditOpen(true))} />}
        {user.role === 'partner' && user.laundryId && (
          <Button label="Open their laundry" variant="ink" icon="storefront-outline" onPress={() => router.push({ pathname: '/admin-laundry/[id]', params: { id: user.laundryId! } })} />
        )}
        <Row gap={spacing.sm}>
          <Button label="Email" variant="secondary" size="md" icon="mail-outline" full={false} style={{ flex: 1 }} onPress={() => Linking.openURL(`mailto:${user.email}`).catch(() => toast('Email is not available here', 'info'))} />
          <Button
            label="Call"
            variant="secondary"
            size="md"
            icon="call-outline"
            full={false}
            style={{ flex: 1 }}
            disabled={!user.phone}
            onPress={() => Linking.openURL(`tel:${user.phone.replace(/\D/g, '')}`).catch(() => toast('Calling is not available here', 'info'))}
          />
        </Row>
        {canSuspend && (
          <Button label={user.suspended ? 'Restore account' : 'Suspend account'} variant={user.suspended ? 'secondary' : 'danger'} size="md" icon={user.suspended ? 'refresh-outline' : 'ban-outline'} loading={busy} onPress={toggleSuspend} />
        )}
      </View>

      {user.role === 'customer' && (
        <>
          <SectionTitle title="Recent orders" />
          {mine.length === 0 ? (
            <T c="textSecondary">No orders yet.</T>
          ) : (
            <View style={{ backgroundColor: colors.card, borderRadius: radius.xl, overflow: 'hidden' }}>
              {mine.slice(0, 10).map((o, i) => (
                <Pressable
                  key={o.id}
                  onPress={() => router.push({ pathname: '/admin-order/[id]', params: { id: o.id } })}
                  accessibilityRole="button"
                  accessibilityLabel={`Order ${o.number}, ${money(o.pricing.totalCents)}`}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border, opacity: pressed ? 0.6 : 1 })}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <T v="title">
                      {o.number} · {o.laundryName}
                    </T>
                    <Row gap={6}>
                      <StatusBadge status={o.status} />
                      <T v="caption" c="textTertiary">
                        {timeAgo(o.createdAt)}
                      </T>
                    </Row>
                  </View>
                  <T v="price">{money(o.pricing.totalCents)}</T>
                </Pressable>
              ))}
            </View>
          )}
        </>
      )}
      <Gap h={spacing.huge} />

      <Sheet visible={creditOpen} onClose={() => setCreditOpen(false)} title="Give credit" subtitle="Added to their balance and used automatically at checkout. They get a notification." footer={<Button label={`Send ${Number.isFinite(cents) && cents > 0 ? money(cents) : ''} credit`} variant="ink" loading={busy} onPress={giveCredit} />}>
        <View style={{ gap: spacing.lg }}>
          <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
            {AMOUNTS.map((a) => (
              <Chip key={a} label={money(a)} selected={!custom && amount === a} onPress={() => (setAmount(a), setCustom(''), setFormError(''))} />
            ))}
          </Row>
          <Field label="Other amount (dollars)" value={custom} onChangeText={(t) => (setCustom(t.replace(/[^0-9.]/g, '')), setFormError(''))} placeholder="15.00" keyboardType="decimal-pad" />
          <Field label="Reason (shown to the customer)" value={reason} onChangeText={setReason} placeholder="Sorry about the late delivery" maxLength={120} />
          {!!formError && <Notice tone="danger" text={formError} />}
        </View>
      </Sheet>
    </Screen>
  );
}
