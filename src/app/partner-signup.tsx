import { router } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { Cover } from '@/components/Cover';
import { Checkbox, LegalConsent } from '@/components/forms';
import { Button, Card, Chip, Divider, Field, Gap, Header, Icon, IconName, Notice, OptionCard, Row, Screen, Stepper, T, Tap, Toggle } from '@/components/ui';
import { Brand, Business } from '@/config/brand';
import { SERVICE_TEMPLATES, hoursPreset } from '@/data/seed';
import { CATEGORY_META, CATEGORY_ORDER, US_STATES, digits, formatPhone, isValidEmail, money } from '@/lib/format';
import type { DayHours, Laundry, ServiceCategory } from '@/lib/types';
import { useApp } from '@/store';
import { radius, spacing, useTheme } from '@/theme';

const STEPS = [
  { title: 'About you', sub: 'The owner or manager who will run this account.' },
  { title: 'Your laundry', sub: 'This is what customers see on your listing.' },
  { title: 'Services and pricing', sub: 'Pick what you offer. You can fine-tune every price later.' },
  { title: 'How you operate', sub: 'Hours, turnaround and delivery. All of this can be changed any time.' },
  { title: 'Review and go live', sub: 'Check the details, then open for orders.' },
];

const COVERS: Laundry['cover'][] = [
  { colors: ['#0F5C4D', '#5FBFA5'], pattern: 'bubbles', icon: 'water' },
  { colors: ['#1E2A4A', '#6C7FD1'], pattern: 'stripes', icon: 'shirt' },
  { colors: ['#2E6B3A', '#B5D86A'], pattern: 'arcs', icon: 'leaf' },
  { colors: ['#C2571A', '#F4B860'], pattern: 'rings', icon: 'sunny' },
  { colors: ['#5B3A6E', '#D49AC8'], pattern: 'waves', icon: 'flower' },
  { colors: ['#1B5E8C', '#7CC8E8'], pattern: 'grid', icon: 'sparkles' },
];
const COVER_NAMES = ['Evergreen', 'Midnight', 'Meadow', 'Sunrise', 'Orchid', 'Harbor'];

const HOURS: { label: string; hours: DayHours[] }[] = [
  { label: 'Every day, 7 AM – 9 PM', hours: hoursPreset('07:00', '21:00') },
  { label: 'Mon – Sat, 8 AM – 7 PM', hours: hoursPreset('08:00', '19:00', { sunClosed: true }) },
  { label: 'Every day, 6 AM – 11 PM', hours: hoursPreset('06:00', '23:00') },
];

const toCents = (s: string) => {
  const n = Number(s.replace(/[^0-9.]/g, ''));
  return s.trim() && Number.isFinite(n) ? Math.round(n * 100) : NaN;
};

function Progress({ step }: { step: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: spacing.xl, paddingBottom: spacing.sm }} accessibilityRole="progressbar" accessibilityLabel={`Step ${step + 1} of ${STEPS.length}`} accessibilityValue={{ min: 1, max: STEPS.length, now: step + 1 }}>
      {STEPS.map((_, i) => (
        <View key={i} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i <= step ? colors.primary : colors.mutedStrong }} />
      ))}
    </View>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <Row between center={false} style={{ paddingVertical: 6 }} gap={spacing.lg}>
      <T v="small" c="textSecondary">
        {label}
      </T>
      <T v="smallBold" style={{ flex: 1, textAlign: 'right' }}>
        {value}
      </T>
    </Row>
  );
}

export default function PartnerSignup() {
  const { colors } = useTheme();
  const registerPartner = useApp((s) => s.registerPartner);
  const [step, setStep] = useState(0);
  const [f, setF] = useState({
    name: '', email: '', phone: '', password: '',
    bizName: '', tagline: '', about: '', bizPhone: '', address: '', city: 'Brooklyn', state: 'NY', zip: '', neighborhood: '',
    wfPrice: '1.95', minOrder: '30.00', deliveryFee: '3.99', freeOver: '45.00', expressFee: '9.00',
  });
  const [cats, setCats] = useState<ServiceCategory[]>(['wash_fold']);
  const [coverIdx, setCoverIdx] = useState(0);
  const [hoursIdx, setHoursIdx] = useState(0);
  const [turnaround, setTurnaround] = useState<24 | 48>(24);
  const [express, setExpress] = useState(true);
  const [eco, setEco] = useState(false);
  const [years, setYears] = useState(1);
  const [agree, setAgree] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof f) => (v: string) => {
    const next = k === 'phone' || k === 'bizPhone' ? formatPhone(v) : k === 'state' ? v.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) : k === 'zip' ? digits(v).slice(0, 5) : v;
    setF((p) => ({ ...p, [k]: next }));
    setErrors((e) => ({ ...e, [k]: '', form: '' }));
  };

  const hasWashFold = cats.includes('wash_fold');
  const wfCents = toCents(f.wfPrice);

  const validate = (n: number) => {
    const e: Record<string, string> = {};
    if (n === 0) {
      if (f.name.trim().length < 2) e.name = 'Enter your full name.';
      if (!isValidEmail(f.email)) e.email = 'Enter a valid email address.';
      else if (useApp.getState().users.some((u) => u.email === f.email.trim().toLowerCase())) e.email = 'An account with this email already exists. Try signing in.';
      if (digits(f.phone).length !== 10) e.phone = 'Enter a 10-digit US mobile number.';
      if (f.password.length < 8) e.password = 'Use at least 8 characters.';
    }
    if (n === 1) {
      if (f.bizName.trim().length < 2) e.bizName = 'Enter the name of your laundry.';
      if (f.tagline.trim().length < 4) e.tagline = 'Add a short line that sells your laundry.';
      if (f.about.trim().length < 20) e.about = 'Tell customers a little more, at least 20 characters.';
      if (digits(f.bizPhone).length !== 10) e.bizPhone = 'Enter a 10-digit business phone number.';
      if (f.address.trim().length < 4) e.address = 'Enter your street address.';
      if (f.neighborhood.trim().length < 2) e.neighborhood = 'Enter your neighborhood.';
      if (f.city.trim().length < 2) e.city = 'Enter your city.';
      if (!US_STATES.includes(f.state)) e.state = 'Use a 2-letter state.';
      if (f.zip.length !== 5) e.zip = 'Enter a 5-digit ZIP.';
    }
    if (n === 2) {
      if (!cats.length) e.form = 'Choose at least one service category.';
      if (hasWashFold && !(wfCents >= 50 && wfCents <= 2000)) e.wfPrice = 'Enter a price between $0.50 and $20.00 per lb.';
    }
    if (n === 3) {
      const min = toCents(f.minOrder);
      const fee = toCents(f.deliveryFee);
      const free = toCents(f.freeOver);
      const ex = toCents(f.expressFee);
      if (!(min >= 0 && min <= 20000)) e.minOrder = 'Enter an amount from $0 to $200.';
      if (!(fee >= 0 && fee <= 5000)) e.deliveryFee = 'Enter an amount from $0 to $50.';
      if (!(free >= 0)) e.freeOver = 'Enter an amount, or 0 to always charge delivery.';
      if (express && !(ex >= 0 && ex <= 10000)) e.expressFee = 'Enter an amount from $0 to $100.';
    }
    if (n === 4 && !agree) e.form = 'Please accept the Terms of Service and Privacy Policy to continue.';
    setErrors(e);
    return !Object.keys(e).length;
  };

  const back = () => {
    if (step > 0) return setStep(step - 1);
    if (router.canGoBack()) router.back();
    else router.replace('/welcome');
  };

  const submit = async () => {
    setBusy(true);
    const mult = hasWashFold ? wfCents / 195 : 1;
    const freeOver = toCents(f.freeOver);
    const res = await registerPartner({
      name: f.name,
      email: f.email,
      phone: f.phone,
      password: f.password,
      laundry: {
        name: f.bizName.trim(),
        tagline: f.tagline.trim(),
        about: f.about.trim(),
        neighborhood: f.neighborhood.trim(),
        address: f.address.trim(),
        city: f.city.trim(),
        state: f.state,
        zip: f.zip,
        phone: f.bizPhone,
        priceLevel: !hasWashFold ? 2 : wfCents < 180 ? 1 : wfCents < 240 ? 2 : 3,
        turnaroundHrs: turnaround,
        expressAvailable: express,
        expressFeeCents: express ? toCents(f.expressFee) : 0,
        expressHrs: turnaround === 24 ? 8 : 24,
        minOrderCents: toCents(f.minOrder),
        deliveryFeeCents: toCents(f.deliveryFee),
        freeDeliveryOverCents: freeOver > 0 ? freeOver : 99999900,
        tags: [`New on ${Brand.name}`, ...(express ? ['Express available'] : []), ...(eco ? ['Eco friendly'] : [])],
        eco,
        hours: HOURS[hoursIdx].hours,
        cover: COVERS[coverIdx],
        yearsInBusiness: years,
        services: SERVICE_TEMPLATES.filter((t) => cats.includes(t.category)).map((t) => ({
          category: t.category,
          name: t.name,
          description: t.description,
          priceCents: t.key === 'wf' ? wfCents : t.category === 'wash_fold' ? Math.max(50, Math.round((t.cents * mult) / 5) * 5) : t.cents,
          unit: t.unit,
          popular: t.popular,
          available: true,
        })),
      },
    });
    setBusy(false);
    if (!res.ok) {
      setStep(0);
      setErrors({ email: res.error });
      return;
    }
    if (router.canDismiss()) router.dismissAll();
    router.replace('/dashboard');
  };

  const next = () => {
    if (!validate(step)) return;
    if (step < STEPS.length - 1) setStep(step + 1);
    else submit();
  };

  const serviceCount = SERVICE_TEMPLATES.filter((t) => cats.includes(t.category)).length;

  return (
    <Screen
      key={step}
      keyboard
      header={
        <>
          <Header title="Become a partner" subtitle={`Step ${step + 1} of ${STEPS.length}`} onBack={back} />
          <Progress step={step} />
        </>
      }
      footer={
        <View style={{ gap: spacing.sm }}>
          {!!errors.form && (
            <T v="small" c="danger" accessibilityLiveRegion="polite">
              {errors.form}
            </T>
          )}
          <Button label={step === STEPS.length - 1 ? 'Open my laundry' : 'Continue'} iconRight={step === STEPS.length - 1 ? undefined : 'arrow-forward'} onPress={next} loading={busy} />
        </View>
      }>
      <T v="display" accessibilityRole="header">
        {STEPS[step].title}
      </T>
      <T c="textSecondary" style={{ marginTop: 6 }}>
        {STEPS[step].sub}
      </T>
      <Gap h={spacing.xxl} />

      {step === 0 && (
        <View style={{ gap: spacing.lg }}>
          <Field label="Your full name" icon="person-outline" value={f.name} onChangeText={set('name')} placeholder="Priya Shah" autoComplete="name" textContentType="name" autoCapitalize="words" error={errors.name} />
          <Field label="Work email" icon="mail-outline" value={f.email} onChangeText={set('email')} placeholder="you@yourlaundry.com" keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" error={errors.email} />
          <Field label="Mobile number" icon="call-outline" value={f.phone} onChangeText={set('phone')} placeholder="(555) 555-0100" keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" error={errors.phone} hint="We text you when a new order comes in." />
          <Field label="Password" icon="lock-closed-outline" value={f.password} onChangeText={set('password')} placeholder="At least 8 characters" secure autoComplete="new-password" textContentType="newPassword" error={errors.password} />
          <Notice icon="storefront-outline" tone="primary" title={`Why partner with ${Brand.name}`} text="No sign-up fee and no monthly fee. You set your own prices, hours and delivery area, and only pay a commission on completed orders." />
        </View>
      )}

      {step === 1 && (
        <View style={{ gap: spacing.lg }}>
          <Field label="Laundry name" icon="storefront-outline" value={f.bizName} onChangeText={set('bizName')} placeholder="Fold & Feather" autoCapitalize="words" error={errors.bizName} />
          <Field label="Tagline" value={f.tagline} onChangeText={set('tagline')} placeholder="Small-batch laundry, folded with care" maxLength={60} error={errors.tagline} hint="One line shown under your name. Up to 60 characters." />
          <Field label="About your laundry" value={f.about} onChangeText={set('about')} placeholder="What makes your laundry special? Machines, detergents, experience, guarantees." multiline maxLength={320} error={errors.about} />
          <Field label="Business phone" icon="call-outline" value={f.bizPhone} onChangeText={set('bizPhone')} placeholder="(718) 555-0100" keyboardType="phone-pad" error={errors.bizPhone} />
          <Field label="Street address" icon="location-outline" value={f.address} onChangeText={set('address')} placeholder="412 7th Ave" autoComplete="street-address" textContentType="streetAddressLine1" autoCapitalize="words" error={errors.address} />
          <Field label="Neighborhood" value={f.neighborhood} onChangeText={set('neighborhood')} placeholder="Park Slope" autoCapitalize="words" error={errors.neighborhood} />
          <Field label="City" value={f.city} onChangeText={set('city')} placeholder="Brooklyn" autoCapitalize="words" textContentType="addressCity" error={errors.city} />
          <Row gap={spacing.md} center={false}>
            <View style={{ flex: 1 }}>
              <Field label="State" value={f.state} onChangeText={set('state')} placeholder="NY" autoCapitalize="characters" maxLength={2} textContentType="addressState" error={errors.state} />
            </View>
            <View style={{ flex: 1.4 }}>
              <Field label="ZIP code" value={f.zip} onChangeText={set('zip')} placeholder="11215" keyboardType="number-pad" maxLength={5} textContentType="postalCode" error={errors.zip} />
            </View>
          </Row>
          <View style={{ gap: spacing.sm }}>
            <T v="smallBold" c="textSecondary">
              Years in business
            </T>
            <Stepper value={years} onChange={setYears} min={0} max={99} unit={years === 1 ? 'yr' : 'yrs'} />
          </View>
          <View style={{ gap: spacing.sm }}>
            <T v="smallBold" c="textSecondary">
              Listing cover
            </T>
            <Cover cover={COVERS[coverIdx]} height={120}>
              <View style={{ position: 'absolute', left: spacing.lg, bottom: spacing.md, right: spacing.lg }}>
                <T v="h2" c="#FFFFFF" numberOfLines={1}>
                  {f.bizName.trim() || 'Your laundry'}
                </T>
              </View>
            </Cover>
            <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
              {COVERS.map((c, i) => (
                <Tap
                  key={i}
                  onPress={() => setCoverIdx(i)}
                  feedback="select"
                  accessibilityRole="radio"
                  accessibilityState={{ selected: i === coverIdx }}
                  accessibilityLabel={`${COVER_NAMES[i]} cover`}
                  style={{ padding: 3, borderRadius: radius.md + 3, borderWidth: 2, borderColor: i === coverIdx ? colors.primary : 'transparent' }}>
                  <Cover cover={c} height={44} rounded={radius.md} iconSize={34} style={{ width: 44 }}>
                    {i === coverIdx && (
                      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
                        <Icon name="checkmark" size={20} color="#FFFFFF" />
                      </View>
                    )}
                  </Cover>
                </Tap>
              ))}
            </Row>
          </View>
        </View>
      )}

      {step === 2 && (
        <View style={{ gap: spacing.md }}>
          {CATEGORY_ORDER.map((c) => {
            const on = cats.includes(c);
            const m = CATEGORY_META[c];
            const count = SERVICE_TEMPLATES.filter((t) => t.category === c).length;
            return (
              <OptionCard
                key={c}
                icon={m.icon as IconName}
                title={m.label}
                subtitle={`${m.blurb} Starts with ${count} items.`}
                selected={on}
                onPress={() => {
                  setCats((p) => (on ? p.filter((x) => x !== c) : [...p, c]));
                  setErrors((e) => ({ ...e, form: '' }));
                }}
                right={<Icon name={on ? 'checkbox' : 'square-outline'} size={24} color={on ? 'primary' : 'textTertiary'} />}
              />
            );
          })}
          {hasWashFold && (
            <Card style={{ gap: spacing.md, marginTop: spacing.sm }}>
              <T v="h3">Wash and fold price</T>
              <Field label="Price per pound (USD)" icon="scale-outline" value={f.wfPrice} onChangeText={set('wfPrice')} placeholder="1.95" keyboardType="decimal-pad" error={errors.wfPrice} hint="Most laundries nearby charge $1.50 to $3.00 per lb. Delicates and whites are scaled to match." />
            </Card>
          )}
          <Notice text={serviceCount ? `We will add ${serviceCount} starter items with typical local prices. Edit, pause or remove any of them from the Services tab.` : 'Choose at least one category to build your starter menu.'} />
        </View>
      )}

      {step === 3 && (
        <View style={{ gap: spacing.xl }}>
          <View style={{ gap: spacing.sm }}>
            <T v="smallBold" c="textSecondary">
              Opening hours
            </T>
            {HOURS.map((h, i) => (
              <OptionCard key={h.label} icon="time-outline" title={h.label} selected={i === hoursIdx} onPress={() => setHoursIdx(i)} />
            ))}
            <T v="caption" c="textTertiary">
              You can set different hours for each day later.
            </T>
          </View>
          <View style={{ gap: spacing.sm }}>
            <T v="smallBold" c="textSecondary">
              Standard turnaround
            </T>
            <Row gap={spacing.sm}>
              <Chip label="Next day (24 hr)" selected={turnaround === 24} onPress={() => setTurnaround(24)} />
              <Chip label="Two days (48 hr)" selected={turnaround === 48} onPress={() => setTurnaround(48)} />
            </Row>
          </View>
          <Card style={{ gap: spacing.md }}>
            <Row between gap={spacing.md}>
              <View style={{ flex: 1 }}>
                <T v="title">Offer express service</T>
                <T v="small" c="textSecondary">
                  {turnaround === 24 ? 'Same-day return for a flat extra fee.' : 'Next-day return for a flat extra fee.'}
                </T>
              </View>
              <Toggle value={express} onChange={setExpress} label="Offer express service" />
            </Row>
            {express && <Field label="Express fee (USD)" icon="flash-outline" value={f.expressFee} onChangeText={set('expressFee')} keyboardType="decimal-pad" placeholder="9.00" error={errors.expressFee} />}
          </Card>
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
      )}

      {step === 4 && (
        <View style={{ gap: spacing.lg }}>
          <Cover cover={COVERS[coverIdx]} height={140}>
            <View style={{ position: 'absolute', left: spacing.lg, bottom: spacing.md, right: spacing.lg }}>
              <T v="h1" c="#FFFFFF" numberOfLines={1}>
                {f.bizName.trim()}
              </T>
              <T v="small" c="#FFFFFF" numberOfLines={1}>
                {f.neighborhood.trim()} · {f.tagline.trim()}
              </T>
            </View>
          </Cover>
          <Card>
            <SummaryRow label="Owner" value={`${f.name.trim()} · ${f.email.trim().toLowerCase()}`} />
            <Divider />
            <SummaryRow label="Address" value={`${f.address.trim()}, ${f.city.trim()}, ${f.state} ${f.zip}`} />
            <Divider />
            <SummaryRow label="Services" value={`${cats.map((c) => CATEGORY_META[c].short).join(', ')} (${serviceCount} items)`} />
            {hasWashFold && (
              <>
                <Divider />
                <SummaryRow label="Wash and fold" value={`${money(wfCents)} per lb`} />
              </>
            )}
            <Divider />
            <SummaryRow label="Hours" value={HOURS[hoursIdx].label} />
            <Divider />
            <SummaryRow label="Turnaround" value={`${turnaround} hr${express ? `, express +${money(toCents(f.expressFee))}` : ''}`} />
            <Divider />
            <SummaryRow label="Minimum order" value={money(toCents(f.minOrder))} />
            <Divider />
            <SummaryRow label="Delivery fee" value={`${money(toCents(f.deliveryFee))}${toCents(f.freeOver) > 0 ? `, free over ${money(toCents(f.freeOver))}` : ''}`} />
          </Card>
          <Notice
            icon="cash-outline"
            tone="primary"
            title={`${Math.round(Business.partnerCommissionRate * 100)}% commission, nothing else`}
            text={`${Brand.name} keeps ${Math.round(Business.partnerCommissionRate * 100)}% of each completed order's cleaning subtotal and express fee. You keep the other ${Math.round((1 - Business.partnerCommissionRate) * 100)}%. Customer tips go to the driver in full.`}
          />
          <Notice icon="shield-checkmark-outline" text={`Every order carries garment protection for the customer, up to ${money(Business.damageCapCentsPerGarment)} per garment and ${money(Business.damageCapCentsPerOrder)} per order. Customers have ${Business.claimWindowDays} days after delivery to report a problem.`} />
          <Checkbox checked={agree} onChange={(v) => (setAgree(v), setErrors((e) => ({ ...e, form: '' })))} label="I am 18 or older and agree to the Terms of Service and Privacy Policy">
            <LegalConsent />
          </Checkbox>
        </View>
      )}
    </Screen>
  );
}
