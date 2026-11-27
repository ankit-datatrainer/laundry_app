import React, { useState } from 'react';
import { View } from 'react-native';

import { AdminState } from '@/components/admin-ui';
import { Sheet, toast } from '@/components/overlays';
import { Badge, Button, Card, Chip, EmptyState, Field, Gap, Header, Notice, Row, Screen, T, Toggle } from '@/components/ui';
import { Promo, admin, runAdmin, useAdminQuery } from '@/lib/admin';
import { money } from '@/lib/format';
import { spacing } from '@/theme';

const describe = (p: Promo) =>
  p.kind === 'percent'
    ? `${Math.round(p.value * 100)}% off${p.maxCents ? `, max ${money(p.maxCents)}` : ''}`
    : p.kind === 'flat'
      ? `${money(p.value)} off`
      : 'Free pickup and delivery';

const KINDS: { value: Promo['kind']; label: string }[] = [
  { value: 'percent', label: 'Percent off' },
  { value: 'flat', label: 'Amount off' },
  { value: 'free_delivery', label: 'Free delivery' },
];

const empty = { code: '', label: '', kind: 'percent' as Promo['kind'], value: '', max: '', firstOrderOnly: false };

export default function AdminPromos() {
  const { data, error, loading, refresh } = useAdminQuery(admin.promos);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);

  const toggle = async (p: Promo) => {
    setToggling(p.code);
    const err = await runAdmin(() => admin.savePromo({ ...p, active: !p.active }));
    setToggling(null);
    if (err) return toast(err, 'error');
    toast(p.active ? `${p.code} paused` : `${p.code} is live`);
    void refresh();
  };

  const save = async () => {
    const e: Record<string, string> = {};
    const code = f.code.trim().toUpperCase();
    if (!/^[A-Z0-9]{3,20}$/.test(code)) e.code = 'Use 3 to 20 letters or numbers, no spaces.';
    if (data?.some((p) => p.code === code)) e.code = 'That code already exists.';
    const n = Number(f.value);
    if (f.kind === 'percent' && !(n >= 1 && n <= 100)) e.value = 'Enter a percent from 1 to 100.';
    if (f.kind === 'flat' && !(n >= 1 && n <= 100)) e.value = 'Enter an amount from $1 to $100.';
    if (f.max && !(Number(f.max) > 0)) e.max = 'Enter a dollar amount, or leave blank.';
    setErrors(e);
    if (Object.keys(e).length) return;
    const promo: Promo = {
      code,
      label: f.label.trim() || code,
      kind: f.kind,
      value: f.kind === 'percent' ? n / 100 : f.kind === 'flat' ? Math.round(n * 100) : 0,
      maxCents: f.kind === 'percent' && f.max ? Math.round(Number(f.max) * 100) : undefined,
      firstOrderOnly: f.firstOrderOnly,
      active: true,
    };
    setBusy(true);
    const err = await runAdmin(() => admin.savePromo(promo));
    setBusy(false);
    if (err) return setErrors({ form: err });
    setOpen(false);
    setF(empty);
    toast(`${code} created and live`);
    void refresh();
  };

  return (
    <Screen
      header={<Header title="Promo codes" subtitle="Customers enter these at checkout" />}
      footer={<Button label="New promo code" variant="ink" icon="add" onPress={() => (setErrors({}), setOpen(true))} />}>
      {!data ? (
        <AdminState loading={loading} error={error} onRetry={refresh} />
      ) : data.length === 0 ? (
        <EmptyState icon="pricetags-outline" title="No promo codes" body="Create one to run a launch offer or win back customers." />
      ) : (
        <View style={{ gap: spacing.md }}>
          {data.map((p) => (
            <Card key={p.code}>
              <Row gap={spacing.md}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Row gap={6}>
                    <T v="h3">{p.code}</T>
                    {p.active ? <Badge label="Live" tone="success" /> : <Badge label="Paused" />}
                  </Row>
                  <T v="small" c="textSecondary">
                    {p.label}
                  </T>
                  <Row gap={6} style={{ flexWrap: 'wrap' }}>
                    <Badge label={describe(p)} tone="primary" />
                    {p.firstOrderOnly && <Badge label="First order only" tone="warning" />}
                  </Row>
                </View>
                <Toggle value={p.active} onChange={() => toggling !== p.code && toggle(p)} label={`${p.code} active`} />
              </Row>
            </Card>
          ))}
        </View>
      )}
      <Gap h={spacing.xl} />

      <Sheet visible={open} onClose={() => setOpen(false)} title="New promo code" footer={<Button label="Create promo" variant="ink" loading={busy} onPress={save} />}>
        <View style={{ gap: spacing.lg }}>
          <Field label="Code" value={f.code} onChangeText={(t) => setF({ ...f, code: t.toUpperCase().replace(/\s/g, '') })} placeholder="SPRING15" autoCapitalize="characters" autoCorrect={false} error={errors.code} maxLength={20} />
          <Field label="Description (shown at checkout)" value={f.label} onChangeText={(t) => setF({ ...f, label: t })} placeholder="15% off spring cleaning" maxLength={80} />
          <View style={{ gap: spacing.sm }}>
            <T v="smallBold" c="textSecondary">
              Type
            </T>
            <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
              {KINDS.map((k) => (
                <Chip key={k.value} label={k.label} selected={f.kind === k.value} onPress={() => setF({ ...f, kind: k.value, value: '', max: '' })} />
              ))}
            </Row>
          </View>
          {f.kind !== 'free_delivery' && (
            <Field
              label={f.kind === 'percent' ? 'Percent off' : 'Amount off (dollars)'}
              value={f.value}
              onChangeText={(t) => setF({ ...f, value: t.replace(/[^0-9.]/g, '') })}
              placeholder={f.kind === 'percent' ? '15' : '5'}
              keyboardType="decimal-pad"
              error={errors.value}
            />
          )}
          {f.kind === 'percent' && <Field label="Maximum discount in dollars (optional)" value={f.max} onChangeText={(t) => setF({ ...f, max: t.replace(/[^0-9.]/g, '') })} placeholder="15" keyboardType="decimal-pad" error={errors.max} />}
          <Row between>
            <View style={{ flex: 1, paddingRight: spacing.md }}>
              <T v="title">First order only</T>
              <T v="small" c="textSecondary">
                Only customers who have never ordered can use it
              </T>
            </View>
            <Toggle value={f.firstOrderOnly} onChange={(v) => setF({ ...f, firstOrderOnly: v })} label="First order only" />
          </Row>
          {!!errors.form && <Notice tone="danger" text={errors.form} />}
        </View>
      </Sheet>
    </Screen>
  );
}
