import React, { useState } from 'react';
import { View } from 'react-native';

import { Cover } from '@/components/Cover';
import { toast } from '@/components/overlays';
import { Button, Card, Chip, EmptyState, Field, Header, Row, Screen, SectionTitle, T, Toggle, goBack } from '@/components/ui';
import { digits, formatPhone } from '@/lib/format';
import { useApp, useCurrentUser, useLaundry } from '@/store';
import { spacing } from '@/theme';

/** Orders above this are treated as "never free" (set by sign-up when the threshold is 0). */
const NEVER_FREE = 5000000;

const toCents = (s: string) => {
  const n = Number(s.replace(',', '.').replace(/[^0-9.]/g, ''));
  return s.trim() && Number.isFinite(n) ? Math.round(n * 100) : NaN;
};
const dollars = (cents: number) => (cents / 100).toFixed(2);

export default function StoreProfile() {
  const user = useCurrentUser();
  const laundry = useLaundry(user?.laundryId);
  const updateLaundry = useApp((s) => s.updateLaundry);

  const [f, setF] = useState({
    zips: laundry?.serviceZips?.join(', ') ?? '',
    rules: laundry?.serviceRules ?? '',
    limit: String(laundry?.sameDayLimit ?? 0),
    cutoff: String(laundry?.cutoffHour ?? 11),
    name: laundry?.name ?? '',
    tagline: laundry?.tagline ?? '',
    about: laundry?.about ?? '',
    phone: laundry?.phone ?? '',
    minOrder: dollars(laundry?.minOrderCents ?? 0),
    deliveryFee: dollars(laundry?.deliveryFeeCents ?? 0),
    freeOver: laundry && laundry.freeDeliveryOverCents < NEVER_FREE ? dollars(laundry.freeDeliveryOverCents) : '0.00',
    expressFee: dollars(laundry?.expressFeeCents ?? 0),
  });
  const [turnaround, setTurnaround] = useState(laundry?.turnaroundHrs ?? 24);
  const [express, setExpress] = useState(laundry?.expressAvailable ?? false);
  const [eco, setEco] = useState(laundry?.eco ?? false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (!laundry) {
    return (
      <Screen header={<Header title="Store profile" />}>
        <EmptyState icon="storefront-outline" title="No laundry on this account" body="We could not find a laundry linked to this account." />
      </Screen>
    );
  }

  const set = (k: keyof typeof f) => (v: string) => {
    setF((p) => ({ ...p, [k]: k === 'phone' ? formatPhone(v) : v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };

  const save = () => {
    const e: Record<string, string> = {};
    const zips = [...new Set(f.zips.split(/[,\s]+/).filter(Boolean))];
    if (zips.some((zip) => !/^\d{5}$/.test(zip))) e.zips = 'Use five-digit ZIP codes separated by commas.';
    if (!/^\d{1,3}$/.test(f.limit) || Number(f.limit) > 500) e.limit = 'Enter a daily limit from 0 to 500.';
    if (!/^\d{1,2}$/.test(f.cutoff) || Number(f.cutoff) < 9 || Number(f.cutoff) > 19) e.cutoff = 'Enter an hour from 9 to 19.';
    const min = toCents(f.minOrder);
    const fee = toCents(f.deliveryFee);
    const free = toCents(f.freeOver);
    const ex = toCents(f.expressFee);
    if (f.name.trim().length < 2) e.name = 'Enter the name of your laundry.';
    if (f.tagline.trim().length < 4) e.tagline = 'Add a short line that sells your laundry.';
    if (f.about.trim().length < 20) e.about = 'Tell customers a little more, at least 20 characters.';
    if (digits(f.phone).length !== 10) e.phone = 'Enter a 10-digit business phone number.';
    if (!(min >= 0 && min <= 20000)) e.minOrder = 'Enter an amount from $0 to $200.';
    if (!(fee >= 0 && fee <= 5000)) e.deliveryFee = 'Enter an amount from $0 to $50.';
    if (!(free >= 0)) e.freeOver = 'Enter an amount, or 0 to always charge delivery.';
    if (express && !(ex >= 0 && ex <= 10000)) e.expressFee = 'Enter an amount from $0 to $100.';
    setErrors(e);
    if (Object.keys(e).length) return toast('Check the highlighted fields', 'error');
    const tags = laundry.tags.filter((t) => t !== 'Express available' && t !== 'Eco friendly');
    updateLaundry(laundry.id, {
      serviceRules: f.rules.trim(),
      serviceZips: zips,
      sameDayLimit: Number(f.limit),
      cutoffHour: Number(f.cutoff),
      name: f.name.trim(),
      tagline: f.tagline.trim(),
      about: f.about.trim(),
      phone: f.phone,
      minOrderCents: min,
      deliveryFeeCents: fee,
      freeDeliveryOverCents: free > 0 ? free : 99999900,
      turnaroundHrs: turnaround,
      expressAvailable: express,
      expressFeeCents: express ? ex : laundry.expressFeeCents,
      expressHrs: Math.min(laundry.expressHrs, turnaround <= 24 ? 8 : 24),
      eco,
      tags: [...tags, ...(express ? ['Express available'] : []), ...(eco ? ['Eco friendly'] : [])],
    });
    toast('Store profile saved');
    goBack('/store');
  };

  return (
    <Screen keyboard header={<Header title="Store profile" subtitle="Shown on your public listing" />} footer={<Button label="Save changes" onPress={save} />}>
      <Cover cover={laundry.cover} height={110} style={{ marginTop: spacing.sm }}>
        <View style={{ position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: spacing.md }}>
          <T v="h2" c="#FFFFFF" numberOfLines={1}>
            {f.name.trim() || 'Your laundry'}
          </T>
          <T v="small" c="#FFFFFF" numberOfLines={1}>
            {f.tagline.trim() || 'Your tagline'}
          </T>
        </View>
      </Cover>

      <SectionTitle title="About" />
      <View style={{ gap: spacing.lg }}>
        <Field label="Laundry name" icon="storefront-outline" value={f.name} onChangeText={set('name')} autoCapitalize="words" maxLength={40} error={errors.name} />
        <Field label="Tagline" value={f.tagline} onChangeText={set('tagline')} maxLength={60} error={errors.tagline} hint="One line shown under your name. Up to 60 characters." />
        <Field label="About your laundry" value={f.about} onChangeText={set('about')} multiline maxLength={320} error={errors.about} hint={`${f.about.length}/320`} />
        <Field label="Business phone" icon="call-outline" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" error={errors.phone} />
      </View>

      <SectionTitle title="Service area and rules" />
      <View style={{ gap: spacing.md }}>
        <Field label="Pickup ZIP codes" value={f.zips} onChangeText={set('zips')} hint="Separate with commas. Leave blank to accept all ZIP codes." error={errors.zips} />
        <Field label="Service rules" value={f.rules} onChangeText={set('rules')} multiline maxLength={600} hint="Explain minimums, delicate items, stains and exclusions." />
        <Field label="Same-day orders per day" value={f.limit} onChangeText={set('limit')} keyboardType="number-pad" error={errors.limit} hint="0 turns off same-day returns. Set a limit only when routes and staffing are confirmed." />
        <Field label="Latest pickup end hour" value={f.cutoff} onChangeText={set('cutoff')} keyboardType="number-pad" error={errors.cutoff} hint="For same-day returns, use local 24-hour time. Enter 13 for 1 PM." />
      </View>

      <SectionTitle title="Turnaround" />
      <View style={{ gap: spacing.md }}>
        <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
          {[
            [12, '12 hours'],
            [24, 'Next day (24 hr)'],
            [48, 'Two days (48 hr)'],
            [72, 'Three days'],
          ].map(([hrs, label]) => (
            <Chip key={hrs} label={label as string} selected={turnaround === hrs} onPress={() => setTurnaround(hrs as number)} />
          ))}
        </Row>
        <Card style={{ gap: spacing.md }}>
          <Row between gap={spacing.md}>
            <View style={{ flex: 1 }}>
              <T v="title">Offer express service</T>
              <T v="small" c="textSecondary">
                A faster return for a flat extra fee per order.
              </T>
            </View>
            <Toggle value={express} onChange={setExpress} label="Offer express service" />
          </Row>
          {express && <Field label="Express fee (USD)" icon="flash-outline" value={f.expressFee} onChangeText={set('expressFee')} keyboardType="decimal-pad" placeholder="9.00" error={errors.expressFee} />}
        </Card>
      </View>

      <SectionTitle title="Orders and delivery" />
      <View style={{ gap: spacing.lg }}>
        <Field label="Minimum order (USD)" icon="basket-outline" value={f.minOrder} onChangeText={set('minOrder')} keyboardType="decimal-pad" placeholder="30.00" error={errors.minOrder} />
        <Field label="Pickup and delivery fee (USD)" icon="car-outline" value={f.deliveryFee} onChangeText={set('deliveryFee')} keyboardType="decimal-pad" placeholder="3.99" error={errors.deliveryFee} />
        <Field label="Free delivery on orders over (USD)" icon="gift-outline" value={f.freeOver} onChangeText={set('freeOver')} keyboardType="decimal-pad" placeholder="45.00" error={errors.freeOver} hint="Enter 0 to always charge the delivery fee." />
        <Card>
          <Row between gap={spacing.md}>
            <View style={{ flex: 1 }}>
              <T v="title">Eco-friendly laundry</T>
              <T v="small" c="textSecondary">
                Shows an Eco badge. Only turn this on if you use high-efficiency machines and plant-based or low-impact detergents.
              </T>
            </View>
            <Toggle value={eco} onChange={setEco} label="Eco-friendly laundry" />
          </Row>
        </Card>
      </View>
    </Screen>
  );
}
