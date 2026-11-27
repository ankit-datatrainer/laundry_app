import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { useBasket } from '@/components/BasketBar';
import { Monogram, ServiceThumb } from '@/components/Cover';
import { confirm } from '@/components/overlays';
import { Button, Card, Divider, EmptyState, Gap, Header, Notice, PriceRow, Row, Screen, Stepper, T, Tap } from '@/components/ui';
import { Business } from '@/config/brand';
import { money, moneyShort, perUnit } from '@/lib/format';
import { useApp } from '@/store';
import { spacing, useTheme } from '@/theme';

export default function Basket() {
  const { colors } = useTheme();
  const { laundry, lines, subtotalCents, hasWeight } = useBasket();
  const setCartQty = useApp((s) => s.setCartQty);
  const clearCart = useApp((s) => s.clearCart);

  if (!laundry || !lines.length)
    return (
      <Screen header={<Header title="Basket" close />}>
        <EmptyState icon="basket-outline" title="Your basket is empty" body="Add a service from any laundry to get started." action="Find a laundry" onAction={() => router.replace('/home')} />
      </Screen>
    );

  const short = Math.max(0, laundry.minOrderCents - subtotalCents);
  const toFree = laundry.deliveryFeeCents > 0 ? Math.max(0, laundry.freeDeliveryOverCents - subtotalCents) : 0;
  const pct = Math.min(1, subtotalCents / Math.max(1, laundry.minOrderCents));

  return (
    <Screen
      header={
        <Header
          title="Basket"
          close
          right={
            <Tap
              feedback={false}
              hitSlop={10}
              accessibilityLabel="Empty basket"
              onPress={async () => {
                if (await confirm({ title: 'Empty your basket?', message: 'All services will be removed.', confirmLabel: 'Empty basket', destructive: true, icon: 'trash-outline' })) clearCart();
              }}>
              <T v="smallBold" c="danger">
                Empty
              </T>
            </Tap>
          }
        />
      }
      footer={
        <View style={{ gap: spacing.sm }}>
          {short > 0 && (
            <T v="small" c="warning" center accessibilityLiveRegion="polite">
              Add {money(short)} more to reach the {moneyShort(laundry.minOrderCents)} minimum
            </T>
          )}
          <Button label="Continue to checkout" iconRight="arrow-forward" disabled={short > 0 || !laundry.acceptingOrders} onPress={() => router.push('/checkout')} />
        </View>
      }>
      <Card onPress={() => router.push({ pathname: '/laundry/[id]', params: { id: laundry.id } })} accessibilityLabel={`Order from ${laundry.name}. Add more services`}>
        <Row gap={spacing.md}>
          <Monogram cover={laundry.cover} size={48} />
          <View style={{ flex: 1 }}>
            <T v="caption" c="textTertiary">
              YOUR ORDER FROM
            </T>
            <T v="h3">{laundry.name}</T>
          </View>
          <T v="smallBold" c="primary">
            Add more
          </T>
        </Row>
      </Card>

      {short > 0 && (
        <View style={{ marginTop: spacing.md }}>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.mutedStrong, overflow: 'hidden' }}>
            <View style={{ width: `${pct * 100}%`, height: 6, backgroundColor: colors.warning, borderRadius: 3 }} />
          </View>
        </View>
      )}

      <Gap />
      <Card padded={false}>
        {lines.map((l, i) => (
          <View key={l.itemId}>
            {i > 0 && <Divider style={{ marginHorizontal: spacing.lg }} />}
            <Row gap={spacing.md} style={{ padding: spacing.lg }}>
              <ServiceThumb service={l} size={56} />
              <View style={{ flex: 1 }}>
                <T v="title">{l.name}</T>
                <T v="small" c="textSecondary">
                  {perUnit(l.priceCents, l.unit)}
                </T>
                <T v="price" style={{ marginTop: 2 }}>
                  {l.unit === 'lb' ? '~' : ''}
                  {money(l.priceCents * l.qty)}
                </T>
              </View>
              <Stepper value={l.qty} onChange={(v) => setCartQty(laundry.id, l.itemId, v)} unit={l.unit === 'lb' ? 'lb' : undefined} max={l.unit === 'lb' ? 150 : 50} compact trash />
            </Row>
          </View>
        ))}
      </Card>

      <Gap />
      <Card>
        <PriceRow label={hasWeight ? 'Estimated subtotal' : 'Subtotal'} value={money(subtotalCents)} bold />
        <T v="small" c="textSecondary" style={{ marginTop: 4 }}>
          Delivery, service fee and tip are shown at checkout before you pay.
        </T>
      </Card>

      <Gap />
      <View style={{ gap: spacing.md }}>
        {hasWeight && <Notice icon="scale-outline" tone="primary" title="You only pay for the actual weight" text={`Wash & fold is weighed at the laundry. One full kitchen-size bag is about ${Business.lbsPerBag} lb. We place a temporary hold now and charge the final amount after weigh-in.`} />}
        {toFree > 0 && short === 0 && <Notice icon="bicycle-outline" tone="neutral" text={`Add ${money(toFree)} more for free pickup and delivery.`} />}
        {!laundry.acceptingOrders && <Notice tone="warning" icon="pause-circle-outline" text={`${laundry.name} has paused new orders. Your basket is saved.`} />}
      </View>
    </Screen>
  );
}
