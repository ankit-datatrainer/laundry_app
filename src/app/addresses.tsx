import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { confirm, toast } from '@/components/overlays';
import { Badge, Button, Card, EmptyState, Header, Icon, IconName, Row, Screen, T } from '@/components/ui';
import { addressLine } from '@/lib/format';
import type { Address } from '@/lib/types';
import { useApp, useCurrentUser } from '@/store';
import { spacing, useTheme } from '@/theme';

const iconFor = (label: string): IconName => {
  const l = label.toLowerCase();
  return l === 'home' ? 'home-outline' : l === 'work' ? 'briefcase-outline' : 'location-outline';
};

export default function Addresses() {
  const { colors } = useTheme();
  const user = useCurrentUser();
  const removeAddress = useApp((s) => s.removeAddress);
  const setDefaultAddress = useApp((s) => s.setDefaultAddress);
  if (!user) return null;

  const add = () => router.push('/address-form');
  const edit = (a: Address) => router.push({ pathname: '/address-form', params: { id: a.id } });
  const remove = async (a: Address) => {
    const yes = await confirm({ title: `Delete ${a.label}?`, message: `${addressLine(a)} will be removed from your saved addresses. Orders already placed are not affected.`, confirmLabel: 'Delete address', destructive: true, icon: 'trash-outline' });
    if (!yes) return;
    removeAddress(a.id);
    toast('Address deleted');
  };

  return (
    <Screen header={<Header title="Addresses" subtitle="Where we pick up and deliver" />} footer={user.addresses.length ? <Button label="Add an address" icon="add" onPress={add} /> : undefined}>
      {user.addresses.length === 0 ? (
        <EmptyState icon="location-outline" title="No addresses yet" body="Add the place where your driver should collect and return your laundry." action="Add an address" onAction={add} />
      ) : (
        <View style={{ gap: spacing.md, marginTop: spacing.sm }}>
          {user.addresses.map((a) => {
            const isDefault = a.id === user.defaultAddressId;
            return (
              <Card key={a.id} style={{ gap: spacing.md }}>
                <Row gap={spacing.md} center={false}>
                  <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: isDefault ? colors.primarySoft : colors.muted, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={iconFor(a.label)} size={20} color={isDefault ? 'onPrimarySoft' : 'text'} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Row gap={spacing.sm}>
                      <T v="h3">{a.label}</T>
                      {isDefault && <Badge label="Default" tone="primary" icon="checkmark" />}
                    </Row>
                    <T c="textSecondary">{addressLine(a)}</T>
                    <T c="textSecondary">
                      {a.city}, {a.state} {a.zip}
                    </T>
                    {!!a.instructions && (
                      <Row gap={6} center={false} style={{ marginTop: 4 }}>
                        <Icon name="chatbox-ellipses-outline" size={14} color="textTertiary" />
                        <T v="small" c="textTertiary" style={{ flex: 1 }}>
                          {a.instructions}
                        </T>
                      </Row>
                    )}
                  </View>
                </Row>
                <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
                  {!isDefault && (
                    <Button
                      label="Make default"
                      size="sm"
                      variant="secondary"
                      full={false}
                      accessibilityLabel={`Make ${a.label} the default address`}
                      onPress={() => {
                        setDefaultAddress(a.id);
                        toast(`${a.label} is now your default`);
                      }}
                    />
                  )}
                  <Button label="Edit" size="sm" variant="secondary" icon="create-outline" full={false} accessibilityLabel={`Edit ${a.label} address`} onPress={() => edit(a)} />
                  <Button label="Delete" size="sm" variant="danger" icon="trash-outline" full={false} accessibilityLabel={`Delete ${a.label} address`} onPress={() => remove(a)} />
                </Row>
              </Card>
            );
          })}
        </View>
      )}
    </Screen>
  );
}
