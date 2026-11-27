import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { confirm, toast } from '@/components/overlays';
import { Button, Card, Chip, Divider, EmptyState, Field, Header, IconName, Row, Screen, T, Toggle, goBack } from '@/components/ui';
import { Business } from '@/config/brand';
import { CATEGORY_META, CATEGORY_ORDER, money } from '@/lib/format';
import type { ServiceCategory, Unit } from '@/lib/types';
import { useApp, useCurrentUser, useLaundry } from '@/store';
import { spacing } from '@/theme';

const UNITS: { value: Unit; label: string; hint: string }[] = [
  { value: 'lb', label: 'Per pound', hint: 'Priced by weight. You weigh the load after pickup.' },
  { value: 'item', label: 'Per item', hint: 'A fixed price for each piece.' },
  { value: 'pair', label: 'Per pair', hint: 'A fixed price for each pair, for shoes.' },
];

export default function ServiceForm() {
  const params = useLocalSearchParams<{ id?: string; category?: string }>();
  const user = useCurrentUser();
  const laundry = useLaundry(user?.laundryId);
  const saveService = useApp((s) => s.saveService);
  const removeService = useApp((s) => s.removeService);
  const existing = laundry?.services.find((s) => s.id === params.id);
  const startCategory = CATEGORY_ORDER.includes(params.category as ServiceCategory) ? (params.category as ServiceCategory) : 'wash_fold';

  const [name, setName] = useState(existing?.name ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [category, setCategory] = useState<ServiceCategory>(existing?.category ?? startCategory);
  const [unit, setUnit] = useState<Unit>(existing?.unit ?? (startCategory === 'wash_fold' ? 'lb' : startCategory === 'shoes' ? 'pair' : 'item'));
  const [price, setPrice] = useState(existing ? (existing.priceCents / 100).toFixed(2) : '');
  const [popular, setPopular] = useState(!!existing?.popular);
  const [available, setAvailable] = useState(existing?.available ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (!laundry || (params.id && !existing)) {
    return (
      <Screen header={<Header title="Service" />}>
        <EmptyState icon="pricetag-outline" title="Service not found" body="This service may have been removed from your menu." action="Back to services" onAction={() => goBack('/menu')} />
      </Screen>
    );
  }

  const cents = Math.round(Number(price.replace(',', '.')) * 100);
  const validPrice = price.trim() !== '' && Number.isFinite(cents) && cents > 0;
  const keep = validPrice ? Math.round(cents * (1 - Business.partnerCommissionRate)) : 0;

  const save = () => {
    const e: Record<string, string> = {};
    if (name.trim().length < 2) e.name = 'Give this service a name customers will recognise.';
    if (!validPrice) e.price = 'Enter a price greater than $0.';
    else if (cents > 100000) e.price = 'Enter a price of $1,000 or less.';
    if (!existing && laundry.services.some((s) => s.name.trim().toLowerCase() === name.trim().toLowerCase() && s.category === category)) e.name = 'You already have a service with this name in this category.';
    setErrors(e);
    if (Object.keys(e).length) return;
    saveService(laundry.id, { id: existing?.id, name: name.trim(), description: description.trim() || undefined, category, unit, priceCents: cents, popular, available });
    toast(existing ? 'Service updated' : 'Service added');
    goBack('/menu');
  };

  const remove = async () => {
    if (!existing) return;
    const yes = await confirm({
      title: `Delete ${existing.name}?`,
      message: 'It will be removed from your menu. Orders that already include it are not affected. To hide it for a while instead, switch it off.',
      confirmLabel: 'Delete service',
      destructive: true,
      icon: 'trash-outline',
    });
    if (!yes) return;
    removeService(laundry.id, existing.id);
    toast('Service deleted', 'info');
    goBack('/menu');
  };

  return (
    <Screen keyboard header={<Header title={existing ? 'Edit service' : 'New service'} subtitle={laundry.name} close />} footer={<Button label={existing ? 'Save changes' : 'Add to menu'} onPress={save} />}>
      <View style={{ gap: spacing.xl, marginTop: spacing.sm }}>
        <Field label="Service name" value={name} onChangeText={(t) => (setName(t), setErrors((e) => ({ ...e, name: '' })))} placeholder="Wash & Fold" autoCapitalize="sentences" maxLength={40} error={errors.name} />
        <Field label="Description (optional)" value={description} onChangeText={setDescription} placeholder="What is included, and how you treat it." multiline maxLength={120} hint={`${description.length}/120`} />

        <View style={{ gap: spacing.sm }}>
          <T v="smallBold" c="textSecondary">
            Category
          </T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }} accessibilityRole="radiogroup">
            {CATEGORY_ORDER.map((c) => (
              <Chip key={c} label={CATEGORY_META[c].short} icon={CATEGORY_META[c].icon as IconName} selected={c === category} onPress={() => setCategory(c)} />
            ))}
          </View>
        </View>

        <View style={{ gap: spacing.sm }}>
          <T v="smallBold" c="textSecondary">
            Priced
          </T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }} accessibilityRole="radiogroup">
            {UNITS.map((u) => (
              <Chip key={u.value} label={u.label} selected={u.value === unit} onPress={() => setUnit(u.value)} />
            ))}
          </View>
          <T v="caption" c="textTertiary">
            {UNITS.find((u) => u.value === unit)?.hint}
          </T>
        </View>

        <Field
          label={`Price ${unit === 'lb' ? 'per pound' : unit === 'pair' ? 'per pair' : 'per item'} (USD)`}
          icon="cash-outline"
          value={price}
          onChangeText={(t) => (setPrice(t.replace(/[^0-9.,]/g, '')), setErrors((e) => ({ ...e, price: '' })))}
          placeholder="0.00"
          keyboardType="decimal-pad"
          error={errors.price}
          hint={validPrice ? `You keep ${money(keep)} after the ${Math.round(Business.partnerCommissionRate * 100)}% commission.` : undefined}
        />

        <Card>
          <Row between gap={spacing.md} style={{ minHeight: 52 }}>
            <View style={{ flex: 1 }}>
              <T v="title">Available to book</T>
              <T v="small" c="textSecondary">
                Switch off to hide it without deleting it.
              </T>
            </View>
            <Toggle value={available} onChange={setAvailable} label="Available to book" />
          </Row>
          <Divider style={{ marginVertical: spacing.md }} />
          <Row between gap={spacing.md} style={{ minHeight: 52 }}>
            <View style={{ flex: 1 }}>
              <T v="title">Mark as popular</T>
              <T v="small" c="textSecondary">
                Highlights it with a Popular badge.
              </T>
            </View>
            <Toggle value={popular} onChange={setPopular} label="Mark as popular" />
          </Row>
        </Card>

        {existing && <Button label="Delete service" variant="danger" icon="trash-outline" size="md" onPress={remove} />}
      </View>
    </Screen>
  );
}
