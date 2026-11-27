import { router } from 'expo-router';
import React from 'react';
import { Pressable, View } from 'react-native';

import { ServiceThumb } from '@/components/Cover';
import { toast } from '@/components/overlays';
import { Badge, Button, Card, Divider, EmptyState, Icon, Notice, Row, Screen, T, Toggle } from '@/components/ui';
import { CATEGORY_META, CATEGORY_ORDER, perUnit } from '@/lib/format';
import type { ServiceCategory } from '@/lib/types';
import { useApp, useCurrentUser, useLaundry } from '@/store';
import { spacing, useTheme } from '@/theme';

export default function Menu() {
  const { colors } = useTheme();
  const user = useCurrentUser();
  const laundry = useLaundry(user?.laundryId);
  const saveService = useApp((s) => s.saveService);

  if (!laundry) {
    return (
      <Screen>
        <EmptyState icon="pricetags-outline" title="No laundry on this account" body="Register your laundry to build a service menu." />
      </Screen>
    );
  }

  const add = (category?: ServiceCategory) => router.push({ pathname: '/service-form', params: category ? { category } : {} });
  const live = laundry.services.filter((s) => s.available).length;
  const groups = CATEGORY_ORDER.map((c) => ({ category: c, items: laundry.services.filter((s) => s.category === c) })).filter((g) => g.items.length);

  return (
    <Screen>
      <Row between style={{ marginTop: spacing.sm }}>
        <View style={{ flex: 1, paddingRight: spacing.md }}>
          <T v="display" accessibilityRole="header">
            Services
          </T>
          <T c="textSecondary" style={{ marginTop: 4 }}>
            {laundry.services.length ? `${live} of ${laundry.services.length} available to customers` : 'Your menu is empty'}
          </T>
        </View>
        <Button label="Add" icon="add" size="md" full={false} onPress={() => add()} accessibilityLabel="Add a service" />
      </Row>

      {!laundry.services.length ? (
        <EmptyState icon="pricetags-outline" title="Build your menu" body="Add the services you offer and set your own prices. Customers can only book what is on your menu." action="Add your first service" onAction={() => add()} />
      ) : (
        <>
          {live === 0 && (
            <View style={{ marginTop: spacing.lg }}>
              <Notice tone="warning" icon="alert-circle-outline" title="Nothing is bookable" text="Every service is switched off, so customers cannot place an order. Turn at least one back on." />
            </View>
          )}
          {groups.map((g) => {
            const m = CATEGORY_META[g.category];
            return (
              <View key={g.category} style={{ marginTop: spacing.xxl }}>
                <Row between style={{ marginBottom: spacing.md }}>
                  <Row gap={spacing.sm} style={{ flex: 1 }}>
                    <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name={m.icon} size={17} color="onPrimarySoft" />
                    </View>
                    <T v="h2" accessibilityRole="header">
                      {m.label}
                    </T>
                  </Row>
                  <Pressable onPress={() => add(g.category)} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Add a ${m.label} service`} style={{ minHeight: 44, justifyContent: 'center' }}>
                    <T v="smallBold" c="primary">
                      Add item
                    </T>
                  </Pressable>
                </Row>
                <Card padded={false}>
                  {g.items.map((s, i) => (
                    <View key={s.id}>
                      {i > 0 && <Divider style={{ marginLeft: spacing.lg }} />}
                      <Row gap={spacing.md} style={{ paddingLeft: spacing.lg, paddingRight: spacing.md }}>
                        <ServiceThumb service={s} size={48} dim={!s.available} />
                        <Pressable
                          onPress={() => router.push({ pathname: '/service-form', params: { id: s.id } })}
                          accessibilityRole="button"
                          accessibilityLabel={`Edit ${s.name}, ${perUnit(s.priceCents, s.unit)}${s.available ? '' : ', unavailable'}`}
                          style={({ pressed }) => ({ flex: 1, minHeight: 64, paddingVertical: spacing.md, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                          <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
                            <T v="title" c={s.available ? 'text' : 'textTertiary'} style={{ flexShrink: 1 }}>
                              {s.name}
                            </T>
                            {s.popular && <Badge label="Popular" tone="accent" />}
                            {!s.available && <Badge label="Off" tone="neutral" icon="pause" />}
                          </Row>
                          <Row gap={6} style={{ marginTop: 2 }}>
                            <T v="smallBold" c={s.available ? 'text' : 'textTertiary'}>
                              {perUnit(s.priceCents, s.unit)}
                            </T>
                            <Icon name="create-outline" size={13} color="textTertiary" />
                            <T v="caption" c="textTertiary">
                              Edit
                            </T>
                          </Row>
                        </Pressable>
                        <Toggle
                          value={s.available}
                          label={`${s.name} available`}
                          onChange={(v) => {
                            saveService(laundry.id, { ...s, available: v });
                            toast(v ? `${s.name} is available` : `${s.name} is paused`, v ? 'success' : 'info');
                          }}
                        />
                      </Row>
                    </View>
                  ))}
                </Card>
              </View>
            );
          })}
        </>
      )}
    </Screen>
  );
}
