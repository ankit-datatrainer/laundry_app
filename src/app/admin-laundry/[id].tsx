import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Linking, View } from 'react-native';

import { AdminState, KV, LaundryBadges, MiniStat, dollars } from '@/components/admin-ui';
import { Cover } from '@/components/Cover';
import { confirm, toast } from '@/components/overlays';
import { Button, Card, Divider, EmptyState, Gap, Header, ListRow, RatingInline, Row, Screen, SectionTitle, T, Toggle } from '@/components/ui';
import { admin, runAdmin, useAdminQuery } from '@/lib/admin';
import { fullDate, isActive, money } from '@/lib/format';
import type { Laundry } from '@/lib/types';
import { spacing } from '@/theme';

type Flags = { verified: boolean; featured: boolean; acceptingOrders: boolean; suspended: boolean };
const flagsOf = (l: Laundry): Flags => ({ verified: !!l.verified, featured: !!l.featured, acceptingOrders: l.acceptingOrders, suspended: !!l.suspended });

export default function AdminLaundry() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const laundries = useAdminQuery(admin.laundries);
  const orders = useAdminQuery(admin.orders);
  const users = useAdminQuery(admin.users);
  const laundry = laundries.data?.find((l) => l.id === id);
  // Optimistic overrides on top of the server values; cleared once the server confirms.
  const [pending, setPending] = useState<Partial<Flags>>({});

  if (!laundries.data || !laundry)
    return (
      <Screen header={<Header title="Laundry" />}>
        {!laundries.data ? (
          <AdminState loading={laundries.loading} error={laundries.error} onRetry={laundries.refresh} />
        ) : (
          <EmptyState icon="storefront-outline" title="Laundry not found" body="It may have been deleted by its owner." />
        )}
      </Screen>
    );

  const flags: Flags = { ...flagsOf(laundry), ...pending };
  const owner = users.data?.find((u) => u.laundryId === laundry.id);
  const mine = (orders.data ?? []).filter((o) => o.laundryId === laundry.id);
  const delivered = mine.filter((o) => o.status === 'delivered');
  const gmv = delivered.reduce((s, o) => s + o.pricing.totalCents, 0);
  const revenue = delivered.reduce((s, o) => s + o.pricing.serviceFeeCents + Math.round((o.pricing.subtotalCents + o.pricing.expressFeeCents) * 0.15), 0);
  const openIssues = mine.filter((o) => o.issue && !o.issue.resolved).length;

  const change = async (key: keyof Flags, value: boolean) => {
    if (key === 'suspended' && value) {
      const yes = await confirm({
        title: `Suspend ${laundry.name}?`,
        message: 'The listing is hidden from customers immediately and no new orders can be placed. Open orders are not affected. The owner is notified.',
        confirmLabel: 'Suspend listing',
        destructive: true,
        icon: 'ban-outline',
      });
      if (!yes) return;
    }
    setPending((p) => ({ ...p, [key]: value }));
    const err = await runAdmin(() => admin.setLaundry(laundry.id, { [key]: value }));
    if (err) {
      setPending((p) => {
        const next = { ...p };
        delete next[key];
        return next;
      });
      return toast(err, 'error');
    }
    toast(
      key === 'verified' ? (value ? 'Laundry verified' : 'Verification removed') : key === 'featured' ? (value ? 'Now featured on home' : 'Removed from featured') : key === 'acceptingOrders' ? (value ? 'Accepting orders' : 'Orders paused') : value ? 'Listing suspended' : 'Listing restored',
    );
    await laundries.refresh();
    setPending({});
  };

  const toggleRow = (k: keyof Flags, title: string, subtitle: string, icon: Parameters<typeof ListRow>[0]['icon']) => (
    <ListRow icon={icon} title={title} subtitle={subtitle} chevron={false} danger={k === 'suspended' && flags.suspended} right={<Toggle value={flags[k]} onChange={(v) => change(k, v)} label={title} />} />
  );

  return (
    <Screen header={<Header title={laundry.name} subtitle={`${laundry.neighborhood || laundry.city}, ${laundry.state}`} />}>
      <Cover cover={laundry.cover} height={150} />
      <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
        <Row between>
          <T v="h1" style={{ flex: 1 }}>
            {laundry.name}
          </T>
          <RatingInline rating={laundry.rating} count={laundry.reviewCount} size={14} />
        </Row>
        <T c="textSecondary">{laundry.tagline}</T>
        <LaundryBadges l={{ ...laundry, ...flags }} />
      </View>

      <SectionTitle title="Controls" />
      <Card style={{ paddingVertical: spacing.xs }}>
        {toggleRow('verified', 'Verified', 'Business details and quality have been checked', 'shield-checkmark-outline')}
        <Divider />
        {toggleRow('featured', 'Featured', 'Shown in “Loved in your neighborhood” on home', 'star-outline')}
        <Divider />
        {toggleRow('acceptingOrders', 'Accepting orders', 'Pause new orders without hiding the listing', 'power-outline')}
        <Divider />
        {toggleRow('suspended', 'Suspended', 'Hide from customers and block new orders', 'ban-outline')}
      </Card>

      <SectionTitle title="Performance" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <MiniStat icon="receipt-outline" label="Orders on Crisply" value={String(mine.length)} />
        <MiniStat icon="checkmark-done-outline" label="Delivered" value={String(delivered.length)} />
        <MiniStat icon="cash-outline" label="Delivered value" value={dollars(gmv)} />
        <MiniStat icon="trending-up-outline" label="Platform revenue" value={money(revenue)} />
        <MiniStat icon="bicycle-outline" label="Active now" value={String(mine.filter((o) => isActive(o.status)).length)} />
        <MiniStat icon="alert-circle-outline" label="Open issues" value={String(openIssues)} />
      </View>

      <SectionTitle title="Business" />
      <Card>
        <KV label="Owner" value={owner ? `${owner.name} · ${owner.email}` : laundry.ownerId ? 'Loading' : 'Demo listing, no owner'} />
        <Divider />
        <KV label="Address" value={`${laundry.address}, ${laundry.city}, ${laundry.state} ${laundry.zip}`} />
        <Divider />
        <KV label="Phone" value={laundry.phone || 'Not set'} />
        <Divider />
        <KV label="Services" value={`${laundry.services.length} (${laundry.services.filter((s) => s.available).length} available)`} />
        <Divider />
        <KV label="Turnaround" value={`${laundry.turnaroundHrs} hr${laundry.expressAvailable ? `, express ${laundry.expressHrs} hr +${money(laundry.expressFeeCents)}` : ''}`} />
        <Divider />
        <KV label="Minimum order" value={money(laundry.minOrderCents)} />
        <Divider />
        <KV label="Joined" value={fullDate(laundry.createdAt)} />
      </Card>

      <View style={{ gap: spacing.sm, marginTop: spacing.xl }}>
        <Button label="View public listing" variant="secondary" icon="open-outline" onPress={() => router.push({ pathname: '/laundry/[id]', params: { id: laundry.id } })} />
        {owner && <Button label="Open owner account" variant="secondary" icon="person-outline" onPress={() => router.push({ pathname: '/admin-user/[id]', params: { id: owner.id } })} />}
        {!!laundry.phone && <Button label={`Call ${laundry.phone}`} variant="ghost" icon="call-outline" onPress={() => Linking.openURL(`tel:${laundry.phone.replace(/\D/g, '')}`).catch(() => toast('Calling is not available here', 'info'))} />}
      </View>
      <Gap h={spacing.huge} />
    </Screen>
  );
}
