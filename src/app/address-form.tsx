import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { Sheet, toast } from '@/components/overlays';
import { Button, Chip, Field, Header, Icon, Row, Screen, T, Tap, Toggle, goBack } from '@/components/ui';
import { US_STATES, digits } from '@/lib/format';
import { useApp, useCurrentUser } from '@/store';
import { radius, spacing, useTheme } from '@/theme';

const LABELS = ['Home', 'Work', 'Other'] as const;

export default function AddressForm() {
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const user = useCurrentUser();
  const saveAddress = useApp((s) => s.saveAddress);
  const existing = user?.addresses.find((a) => a.id === id);

  const startKind = existing ? (LABELS.find((l) => l === existing.label) ?? 'Other') : 'Home';
  const [kind, setKind] = useState<(typeof LABELS)[number]>(startKind);
  const [custom, setCustom] = useState(existing && startKind === 'Other' && existing.label !== 'Other' ? existing.label : '');
  const [f, setF] = useState({
    line1: existing?.line1 ?? '',
    line2: existing?.line2 ?? '',
    city: existing?.city ?? '',
    state: existing?.state ?? 'NY',
    zip: existing?.zip ?? '',
    instructions: existing?.instructions ?? '',
  });
  const [makeDefault, setMakeDefault] = useState(existing ? existing.id === user?.defaultAddressId : true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [picker, setPicker] = useState(false);

  if (!user) return null;

  const set = (k: keyof typeof f) => (v: string) => {
    setF((p) => ({ ...p, [k]: k === 'zip' ? digits(v).slice(0, 5) : v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };

  const submit = () => {
    const e: Record<string, string> = {};
    if (f.line1.trim().length < 4) e.line1 = 'Enter the street address, including the building number.';
    if (f.city.trim().length < 2) e.city = 'Enter the city.';
    if (!/^\d{5}$/.test(f.zip)) e.zip = 'Enter a 5-digit ZIP code.';
    setErrors(e);
    if (Object.keys(e).length) return;
    saveAddress(
      {
        id: existing?.id,
        label: kind === 'Other' ? custom.trim() || 'Other' : kind,
        line1: f.line1.trim(),
        line2: f.line2.trim() || undefined,
        city: f.city.trim(),
        state: f.state,
        zip: f.zip,
        instructions: f.instructions.trim() || undefined,
      },
      makeDefault,
    );
    toast(existing ? 'Address updated' : 'Address saved');
    goBack('/addresses');
  };

  const isOnlyAddress = user.addresses.length === 0 || (user.addresses.length === 1 && !!existing);

  return (
    <Screen keyboard header={<Header title={existing ? 'Edit address' : 'New address'} close />} footer={<Button label={existing ? 'Save changes' : 'Save address'} onPress={submit} />}>
      <T v="smallBold" c="textSecondary" style={{ marginTop: spacing.sm, marginBottom: spacing.sm }}>
        Label
      </T>
      <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
        {LABELS.map((l) => (
          <Chip key={l} label={l} selected={kind === l} icon={l === 'Home' ? 'home-outline' : l === 'Work' ? 'briefcase-outline' : 'location-outline'} onPress={() => setKind(l)} />
        ))}
      </Row>

      <View style={{ gap: spacing.lg, marginTop: spacing.xl }}>
        {kind === 'Other' && <Field label="Name this place" value={custom} onChangeText={(t) => setCustom(t.slice(0, 24))} placeholder="Gym, Mom's house, Studio" autoCapitalize="words" />}
        <Field label="Street address" icon="location-outline" value={f.line1} onChangeText={set('line1')} placeholder="284 Prospect Pl" autoComplete="address-line1" textContentType="streetAddressLine1" autoCapitalize="words" error={errors.line1} />
        <Field label="Apartment, suite or floor (optional)" value={f.line2} onChangeText={set('line2')} placeholder="Apt 3B" autoComplete="address-line2" textContentType="streetAddressLine2" autoCapitalize="words" />
        <Field label="City" value={f.city} onChangeText={set('city')} placeholder="Brooklyn" autoCapitalize="words" textContentType="addressCity" error={errors.city} />
        <Row gap={spacing.md} center={false}>
          <View style={{ flex: 1, gap: 6 }}>
            <T v="smallBold" c="textSecondary">
              State
            </T>
            <Tap
              onPress={() => setPicker(true)}
              feedback="select"
              scaleTo={0.985}
              accessibilityLabel={`State, ${f.state}. Double tap to change`}
              style={{ minHeight: 54, borderRadius: radius.lg, paddingHorizontal: spacing.lg, backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <T v="bodyMedium">{f.state}</T>
              <Icon name="chevron-down" size={18} color="textSecondary" />
            </Tap>
          </View>
          <View style={{ flex: 1 }}>
            <Field label="ZIP code" value={f.zip} onChangeText={set('zip')} placeholder="11238" keyboardType="number-pad" autoComplete="postal-code" textContentType="postalCode" maxLength={5} error={errors.zip} />
          </View>
        </Row>
        <Field
          label="Pickup and delivery instructions (optional)"
          value={f.instructions}
          onChangeText={(t) => set('instructions')(t.slice(0, 200))}
          placeholder="Buzzer code, doorman, where to leave bags"
          multiline
          maxLength={200}
          hint="Shared with your driver for orders to this address."
        />
        <Row between gap={spacing.md} style={{ minHeight: 48 }}>
          <View style={{ flex: 1 }}>
            <T v="title">Use as my default address</T>
            <T v="small" c="textSecondary">
              {isOnlyAddress ? 'Your only address is always the default.' : 'Preselected when you book a pickup.'}
            </T>
          </View>
          <Toggle value={isOnlyAddress ? true : makeDefault} onChange={(v) => !isOnlyAddress && setMakeDefault(v)} label="Use as my default address" />
        </Row>
      </View>

      <Sheet visible={picker} onClose={() => setPicker(false)} title="Select a state">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingBottom: spacing.lg }} accessibilityRole="radiogroup">
          {US_STATES.map((s) => (
            <Chip
              key={s}
              label={s}
              selected={s === f.state}
              onPress={() => {
                setF((p) => ({ ...p, state: s }));
                setPicker(false);
              }}
            />
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}
