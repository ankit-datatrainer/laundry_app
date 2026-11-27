import React, { useState } from 'react';
import { View } from 'react-native';

import { toast } from '@/components/overlays';
import { Badge, Button, Card, Divider, EmptyState, Header, Icon, Notice, Row, Screen, T, Tap, Toggle, goBack } from '@/components/ui';
import { dayName, hour12 } from '@/lib/format';
import type { DayHours } from '@/lib/types';
import { useApp, useCurrentUser, useLaundry } from '@/store';
import { spacing, useTheme } from '@/theme';

const ORDER = [1, 2, 3, 4, 5, 6, 0];
const hr = (hhmm: string) => Number(hhmm.split(':')[0]);
const hhmm = (h: number) => `${String(h).padStart(2, '0')}:00`;

function HourPicker({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (h: number) => void }) {
  const { colors } = useTheme();
  const btn = (dir: -1 | 1) => {
    const next = value + dir;
    const disabled = next < min || next > max;
    return (
      <Tap
        onPress={() => onChange(next)}
        disabled={disabled}
        feedback="select"
        hitSlop={6}
        accessibilityLabel={`${label} ${dir === 1 ? 'one hour later' : 'one hour earlier'}`}
        style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.muted, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={dir === 1 ? 'add' : 'remove'} size={18} />
      </Tap>
    );
  };
  return (
    <View style={{ flex: 1, gap: 6 }}>
      <T v="caption" c="textSecondary">
        {label}
      </T>
      <Row between gap={spacing.xs}>
        {btn(-1)}
        <T v="bodyBold" accessibilityLiveRegion="polite" style={{ minWidth: 58, textAlign: 'center' }}>
          {hour12(hhmm(value))}
        </T>
        {btn(1)}
      </Row>
    </View>
  );
}

export default function StoreHours() {
  const user = useCurrentUser();
  const laundry = useLaundry(user?.laundryId);
  const updateLaundry = useApp((s) => s.updateLaundry);
  const [hours, setHours] = useState<DayHours[]>(() => ORDER.map((d) => laundry?.hours.find((h) => h.day === d) ?? { day: d, open: '07:00', close: '21:00', closed: true }));

  if (!laundry) {
    return (
      <Screen header={<Header title="Opening hours" />}>
        <EmptyState icon="time-outline" title="No laundry on this account" body="We could not find a laundry linked to this account." />
      </Screen>
    );
  }

  const patch = (day: number, p: Partial<DayHours>) => setHours((all) => all.map((h) => (h.day === day ? { ...h, ...p } : h)));
  const openDays = hours.filter((h) => !h.closed).length;
  const monday = hours.find((h) => h.day === 1);

  const copyMonday = () => {
    if (!monday) return;
    setHours((all) => all.map((h) => ({ ...h, open: monday.open, close: monday.close, closed: monday.closed })));
    toast('Monday hours copied to every day', 'info');
  };

  const save = () => {
    if (!openDays) return toast('Stay open at least one day a week', 'error');
    updateLaundry(laundry.id, { hours: [...hours].sort((a, b) => a.day - b.day) });
    toast('Opening hours saved');
    goBack('/store');
  };

  return (
    <Screen header={<Header title="Opening hours" subtitle={`Open ${openDays} day${openDays === 1 ? '' : 's'} a week`} />} footer={<Button label="Save hours" onPress={save} />}>
      <Notice icon="calendar-outline" text="Customers can only book pickup and delivery windows that fall inside these hours. Windows are two hours long, so allow at least two hours a day." />
      <Button label="Copy Monday to every day" variant="secondary" size="md" icon="copy-outline" onPress={copyMonday} style={{ marginTop: spacing.md }} />

      <Card style={{ marginTop: spacing.lg }} padded={false}>
        {hours.map((h, i) => {
          const o = hr(h.open);
          const c = hr(h.close);
          return (
            <View key={h.day}>
              {i > 0 && <Divider />}
              <View style={{ padding: spacing.lg, gap: spacing.md }}>
                <Row between gap={spacing.md} style={{ minHeight: 44 }}>
                  <View style={{ flex: 1 }}>
                    <T v="title">{dayName(h.day, true)}</T>
                    <T v="small" c="textSecondary">
                      {h.closed ? 'No pickups or deliveries' : `${hour12(h.open)} to ${hour12(h.close)}`}
                    </T>
                  </View>
                  <Badge label={h.closed ? 'Closed' : 'Open'} tone={h.closed ? 'neutral' : 'success'} />
                  <Toggle value={!h.closed} onChange={(v) => patch(h.day, { closed: !v })} label={`Open on ${dayName(h.day, true)}`} />
                </Row>
                {!h.closed && (
                  <Row gap={spacing.xl} center={false}>
                    <HourPicker label="Opens" value={o} min={5} max={c - 2} onChange={(v) => patch(h.day, { open: hhmm(v) })} />
                    <HourPicker label="Closes" value={c} min={o + 2} max={23} onChange={(v) => patch(h.day, { close: hhmm(v) })} />
                  </Row>
                )}
              </View>
            </View>
          );
        })}
      </Card>
    </Screen>
  );
}
