import React from 'react';
import { View } from 'react-native';

import type { CarePreferences } from '@/lib/types';
import { spacing } from '@/theme';

import { Card, Chip, Divider, Field, Icon, IconName, Row, T, Toggle } from './ui';

type Opt<V extends string> = [V, string];

const DETERGENT: Opt<CarePreferences['detergent']>[] = [
  ['standard', 'Standard'],
  ['hypoallergenic', 'Hypoallergenic'],
  ['scent_free', 'Scent free'],
  ['eco', 'Eco plant-based'],
];
const WATER: Opt<CarePreferences['waterTemp']>[] = [
  ['cold', 'Cold'],
  ['warm', 'Warm'],
  ['hot', 'Hot'],
];
const HEAT: Opt<CarePreferences['dryHeat']>[] = [
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
];
const FINISH: Opt<CarePreferences['finish']>[] = [
  ['fold', 'Fold'],
  ['hang', 'Hang'],
];
const STARCH: Opt<CarePreferences['starch']>[] = [
  ['none', 'None'],
  ['light', 'Light'],
  ['heavy', 'Heavy'],
];

const label = <V extends string>(opts: Opt<V>[], v: V) => opts.find((o) => o[0] === v)?.[1] ?? v;

/** Short human labels, e.g. for an order summary or a checkout row. */
export function carePrefsSummary(p: CarePreferences): string[] {
  const out = [
    `${label(DETERGENT, p.detergent)} detergent`,
    `${label(WATER, p.waterTemp)} wash`,
    `${label(HEAT, p.dryHeat)} dryer heat`,
    p.finish === 'hang' ? 'Returned on hangers' : 'Folded',
  ];
  if (p.softener) out.push('Fabric softener');
  if (p.starch !== 'none') out.push(`${label(STARCH, p.starch)} starch`);
  return out;
}

function ChoiceGroup<V extends string>({
  title,
  hint,
  icon,
  options,
  value,
  onChange,
}: {
  title: string;
  hint?: string;
  icon: IconName;
  options: Opt<V>[];
  value: V;
  onChange: (v: V) => void;
}) {
  return (
    <View style={{ gap: spacing.sm }} accessibilityRole="radiogroup" accessibilityLabel={title}>
      <Row gap={spacing.sm}>
        <Icon name={icon} size={18} color="textSecondary" />
        <T v="title">{title}</T>
      </Row>
      {!!hint && (
        <T v="small" c="textSecondary">
          {hint}
        </T>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: 2 }}>
        {options.map(([v, text]) => (
          <Chip key={v} label={text} selected={v === value} icon={v === value ? 'checkmark' : undefined} onPress={() => onChange(v)} />
        ))}
      </View>
    </View>
  );
}

export function CarePrefsEditor({ value, onChange }: { value: CarePreferences; onChange: (v: CarePreferences) => void }) {
  const set = <K extends keyof CarePreferences>(k: K) => (v: CarePreferences[K]) => onChange({ ...value, [k]: v });
  return (
    <View style={{ gap: spacing.lg }}>
      <Card style={{ gap: spacing.lg }}>
        <ChoiceGroup title="Detergent" hint="Hypoallergenic and scent-free options are free of dyes and perfumes." icon="flask-outline" options={DETERGENT} value={value.detergent} onChange={set('detergent')} />
        <Divider />
        <ChoiceGroup title="Water temperature" hint="Cold is gentlest on colors and uses the least energy." icon="thermometer-outline" options={WATER} value={value.waterTemp} onChange={set('waterTemp')} />
        <Divider />
        <ChoiceGroup title="Dryer heat" icon="sunny-outline" options={HEAT} value={value.dryHeat} onChange={set('dryHeat')} />
      </Card>

      <Card style={{ gap: spacing.lg }}>
        <ChoiceGroup title="Finish" hint="Hung items come back on hangers in a garment cover." icon="shirt-outline" options={FINISH} value={value.finish} onChange={set('finish')} />
        <Divider />
        <ChoiceGroup title="Starch" hint="Applies to pressed shirts only." icon="layers-outline" options={STARCH} value={value.starch} onChange={set('starch')} />
        <Divider />
        <Row between gap={spacing.md} style={{ minHeight: 48 }}>
          <Row gap={spacing.sm} style={{ flex: 1 }}>
            <Icon name="flower-outline" size={18} color="textSecondary" />
            <View style={{ flex: 1 }}>
              <T v="title">Fabric softener</T>
              <T v="small" c="textSecondary">
                Leave off for towels and activewear.
              </T>
            </View>
          </Row>
          <Toggle value={value.softener} onChange={set('softener')} label="Fabric softener" />
        </Row>
      </Card>

      <Field
        label="Notes for your laundry"
        value={value.notes}
        onChangeText={(t) => set('notes')(t.slice(0, 300))}
        placeholder="Allergies, items to keep separate, anything we should know"
        multiline
        maxLength={300}
        hint={`${value.notes.length}/300`}
      />
    </View>
  );
}
