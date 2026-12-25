import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { useBasket } from '@/components/BasketBar';
import { MethodBadges, PayOption } from '@/components/PaymentMethods';
import { CarePrefsEditor, carePrefsSummary } from '@/components/CarePrefsEditor';
import { Sheet, toast } from '@/components/overlays';
import { Badge, Button, Card, Chip, Divider, EmptyState, Field, Gap, Header, IconName, Notice, OptionCard, PriceRow, Row, Screen, T, Tap, Toggle } from '@/components/ui';
import { Business, PROMOS } from '@/config/brand';
import { addressFull, brandLabel, dayName, fromDateKey, money, relativeDay, turnaroundLabel, windowLabel } from '@/lib/format';
import { cloud, loadPaymentConfig } from '@/lib/cloud';
import { startCheckout } from '@/lib/payments';
import { DaySlots, computePricing, deliverySlots, firstAvailable, pickupSlots } from '@/lib/pricing';
import type { CarePreferences, PaymentMode, Slot } from '@/lib/types';
import { cloudEnabled } from '@/lib/supabase';
import { useApp, useCurrentUser } from '@/store';
import { radius, spacing, useTheme } from '@/theme';

const TIPS = [0, 300, 500, 800];

function Section({ icon, title, action, onAction, children }: { icon: IconName; title: string; action?: string; onAction?: () => void; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <Card style={{ gap: spacing.md }}>
      <Row gap={spacing.sm}>
        <Ionicons name={icon} size={18} color={colors.primary} />
        <T v="h3" style={{ flex: 1 }} accessibilityRole="header">
          {title}
        </T>
        {action && (
          <Tap onPress={onAction} feedback={false} hitSlop={12} accessibilityLabel={`${action} ${title.toLowerCase()}`}>
            <T v="smallBold" c="primary">
              {action}
            </T>
          </Tap>
        )}
      </Row>
      {children}
    </Card>
  );
}

function SlotPicker({ days, value, onChange }: { days: DaySlots[]; value?: Slot; onChange: (s: Slot) => void }) {
  const { colors } = useTheme();
  const day = days.find((d) => d.date === value?.date) ?? days[0];
  if (!day) return <T c="textSecondary">No windows available. Try another pickup time.</T>;
  return (
    <View style={{ gap: spacing.md }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }} style={{ marginHorizontal: -spacing.lg }} contentInset={{ left: spacing.lg, right: spacing.lg }}>
        <View style={{ width: spacing.lg - spacing.sm }} />
        {days.map((d) => {
          const on = d.date === day.date;
          const any = d.windows.some((w) => w.available);
          const dt = fromDateKey(d.date);
          return (
            <Tap
              key={d.date}
              disabled={!any}
              feedback="select"
              onPress={() => {
                const first = d.windows.find((w) => w.available);
                if (first) onChange({ date: d.date, window: first.window });
              }}
              accessibilityLabel={`${relativeDay(d.date)}${any ? '' : ', unavailable'}`}
              accessibilityState={{ selected: on, disabled: !any }}
              style={{ width: 64, height: 72, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: on ? colors.ink : colors.muted }}>
              <T v="caption" c={on ? 'onInk' : 'textSecondary'}>
                {relativeDay(d.date) === 'Today' ? 'Today' : dayName(dt.getDay())}
              </T>
              <T v="h2" c={on ? 'onInk' : 'text'}>
                {dt.getDate()}
              </T>
            </Tap>
          );
        })}
        <View style={{ width: spacing.lg - spacing.sm }} />
      </ScrollView>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {day.windows.map((w) => {
          const on = value?.date === day.date && value.window === w.window;
          return (
            <Tap
              key={w.window}
              disabled={!w.available}
              feedback="select"
              onPress={() => onChange({ date: day.date, window: w.window })}
              accessibilityLabel={`${windowLabel(w.window)}${w.available ? '' : ', unavailable'}`}
              accessibilityState={{ selected: on, disabled: !w.available }}
              style={{ width: '48%', flexGrow: 1, height: 46, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.card }}>
              <T v="smallBold" c={on ? 'onPrimarySoft' : 'text'} style={!w.available ? { textDecorationLine: 'line-through' } : undefined}>
                {windowLabel(w.window)}
              </T>
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

export default function Checkout() {
  const { colors } = useTheme();
  const user = useCurrentUser();
  const { laundry, lines, hasWeight } = useBasket();
  const placeOrder = useApp((s) => s.placeOrder);
  const sync = useApp((s) => s.sync);
  const orders = useApp((s) => s.orders);
  const config = useApp((s) => s.paymentConfig);

  // The admin may have changed the ways to pay since the app loaded.
  useEffect(() => {
    if (!cloudEnabled) return;
    loadPaymentConfig().then(
      (paymentConfig) => useApp.setState({ paymentConfig }),
      () => undefined,
    );
  }, []);

  const [speed, setSpeed] = useState<'standard' | 'express'>('standard');
  const [addressId, setAddressId] = useState(user?.defaultAddressId);
  const [paymentId, setPaymentId] = useState(user?.defaultPaymentId);
  const [payChoice, setPayChoice] = useState<PaymentMode | undefined>();
  const [prefs, setPrefs] = useState<CarePreferences | undefined>(user?.carePrefs);
  const [tip, setTip] = useState(300);
  const [promoInput, setPromoInput] = useState('');
  const [promo, setPromo] = useState<string | undefined>();
  const [promoError, setPromoError] = useState('');
  const [useCredit, setUseCredit] = useState(true);
  const [sheet, setSheet] = useState<'address' | 'payment' | 'prefs' | null>(null);
  const [pickup, setPickup] = useState<Slot | undefined>();
  const [delivery, setDelivery] = useState<Slot | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const hours = laundry?.hours;
  const turnaround = laundry ? (speed === 'express' ? laundry.expressHrs : laundry.turnaroundHrs) : 24;
  const pickDays = useMemo(() => (hours ? pickupSlots(hours) : []), [hours]);
  const effectivePickup = pickup ?? firstAvailable(pickDays);
  const laundryId = laundry?.id;
  const pickupDate = effectivePickup?.date;
  const checkCapacity = cloudEnabled && !!laundry?.ownerId;
  const capacityKey = laundryId + '/' + pickupDate;
  const [availableDay, setAvailableDay] = useState('');
  useEffect(() => {
    if (!checkCapacity || !laundryId || !pickupDate || !laundry?.sameDayLimit) return;
    let active = true;
    cloud.sameDayAvailable(laundryId, pickupDate).then(
      (ok) => { if (active) setAvailableDay(ok ? capacityKey : ''); },
      () => { if (active) setAvailableDay(''); },
    );
    return () => { active = false; };
  }, [checkCapacity, laundryId, pickupDate, capacityKey, laundry?.sameDayLimit]);
  const pickupEnd = Number(effectivePickup?.window.slice(6, 8));
  const allowSameDay = !checkCapacity || (!!laundry?.sameDayLimit && availableDay === capacityKey && pickupEnd <= (laundry.cutoffHour ?? 11));
  const allDays = useMemo(() => (hours && effectivePickup ? deliverySlots(hours, effectivePickup, turnaround) : []), [hours, effectivePickup, turnaround]);
  const delDays = allowSameDay ? allDays : allDays.filter((day) => day.date !== pickupDate);
  const deliveryValid = delivery && delDays.some((d) => d.date === delivery.date && d.windows.some((w) => w.window === delivery.window && w.available));
  const effectiveDelivery = deliveryValid ? delivery : firstAvailable(delDays);

  if (!user || !laundry || !lines.length)
    return (
      <Screen header={<Header title="Checkout" />}>
        <EmptyState icon="basket-outline" title="Nothing to check out" body="Your basket is empty." action="Find a laundry" onAction={() => router.replace('/home')} />
      </Screen>
    );

  // Fall back to the defaults if the chosen address or card was removed (or one was just added) from another screen.
  const address = user.addresses.find((a) => a.id === addressId) ?? user.addresses.find((a) => a.id === user.defaultAddressId) ?? user.addresses[0];
  const outside = address && laundry.serviceZips?.length && !laundry.serviceZips.includes(address.zip.slice(0, 5));
  const payment = user.payments.find((p) => p.id === paymentId) ?? user.payments.find((p) => p.id === user.defaultPaymentId) ?? user.payments[0];
  const carePrefs = prefs ?? user.carePrefs;
  const pricing = computePricing({ laundry, lines, speed, tipCents: tip, promoCode: promo, availableCreditCents: useCredit ? user.creditCents : 0, state: address?.state });
  const isFirstOrder = !orders.some((o) => o.customerId === user.id);

  // Ways to pay, as switched on by the admin. Online (Stripe) first, then test cards, then cash.
  const cashAllowed = config.cash && pricing.totalCents <= config.cashMaxCents;
  const modes: PaymentMode[] = [...(config.stripe ? (['stripe'] as const) : []), ...(config.demo ? (['demo'] as const) : []), ...(config.cash ? (['cash'] as const) : [])];
  const usable = (m: PaymentMode) => modes.includes(m) && (m !== 'cash' || cashAllowed);
  const payMode: PaymentMode | undefined = payChoice && usable(payChoice) ? payChoice : modes.find(usable);

  const applyPromo = () => {
    const code = promoInput.trim().toUpperCase();
    const p = PROMOS[code];
    if (!p) return setPromoError('That code is not valid.');
    if (user.usedPromos.includes(code)) return setPromoError('You have already used this code.');
    if (p.firstOrderOnly && !isFirstOrder) return setPromoError('This code is for first orders only.');
    setPromo(code);
    setPromoError('');
    setPromoInput('');
    toast(`${code} applied`);
  };

  const openOrder = (id: string, placed: boolean) => {
    if (router.canDismiss()) router.dismissAll();
    router.replace({ pathname: '/order/[id]', params: placed ? { id, placed: '1' } : { id } });
  };

  const submit = () => {
    setError('');
    if (!address) return setError('Add a pickup address to continue.');
    if (checkCapacity && laundry.sameDayLimit === undefined) return setError('This laundry needs a booking update. Please contact support.');
    if (outside) return setError('Choose a pickup address in this laundry’s service area.');
    if (!payMode) return setError(config.cash && !cashAllowed ? `Cash is available for orders up to ${money(config.cashMaxCents)}.` : 'No way to pay is available right now. Please try again later.');
    if (payMode === 'demo' && !payment) return setError('Add a test card to continue.');
    if (!effectivePickup || !effectiveDelivery) return setError('Choose a pickup and delivery window.');
    setBusy(true);
    // A short minimum delay mirrors the payment authorisation round trip, even offline.
    const minDelay = new Promise((r) => setTimeout(r, 600));
    placeOrder({
      speed,
      pickup: effectivePickup,
      delivery: effectiveDelivery,
      addressId: address.id,
      paymentMode: payMode,
      paymentId: payMode === 'demo' ? payment?.id : undefined,
      carePrefs,
      tipCents: tip,
      promoCode: promo,
      useCredit,
    }).then(async (res) => {
      await minDelay;
      if (!res.ok) {
        setBusy(false);
        if (res.error.includes('Same-day service')) setAvailableDay('');
        return setError(res.error);
      }
      if (res.data.status !== 'awaiting_payment') {
        setBusy(false);
        return openOrder(res.data.id, true);
      }
      // Online: the order is saved; now the customer pays on the secure Stripe page.
      try {
        const outcome = await startCheckout(res.data.id);
        if (outcome === 'redirected') return; // the browser is on its way to Stripe
        await sync();
        setBusy(false);
        openOrder(res.data.id, outcome === 'paid');
      } catch (e) {
        setBusy(false);
        toast((e as Error).message, 'error');
        openOrder(res.data.id, false);
      }
    });
  };

  const buttonLabel = `${payMode === 'stripe' ? 'Continue to payment' : 'Place order'} · ${hasWeight ? '~' : ''}${money(pricing.totalCents)}`;
  const footnote =
    payMode === 'stripe'
      ? hasWeight
        ? 'You pay on the secure Stripe page. We hold the estimate and charge only the final amount after weigh-in.'
        : 'You pay on the secure Stripe page. We hold the amount and charge it when the laundry confirms.'
      : payMode === 'cash'
        ? `Pay your driver in cash at delivery${hasWeight ? '. The final amount is set at weigh-in' : ''}.`
        : hasWeight
          ? 'We place a temporary hold now. You are charged the final amount after weigh-in.'
          : 'You are charged when the laundry confirms your order.';

  return (
    <Screen
      keyboard
      header={<Header title="Checkout" subtitle={laundry.name} />}
      footer={
        <View style={{ gap: spacing.sm }}>
          {!!error && (
            <T v="small" c="danger" center accessibilityLiveRegion="assertive">
              {error}
            </T>
          )}
          <Button label={buttonLabel} onPress={submit} loading={busy} icon={payMode === 'cash' ? 'cash-outline' : 'lock-closed'} />
          <T v="caption" c="textTertiary" center>
            {footnote}{hasWeight && cloudEnabled && laundry.ownerId ? ' We’ll ask you to approve any increase before cleaning.' : ''}
          </T>
        </View>
      }>
      <View style={{ gap: spacing.md }}>
        <Section icon="location-outline" title="Pickup & delivery address" action={address ? 'Change' : undefined} onAction={() => setSheet('address')}>
          {address ? (
            <View>
              <T v="title">{address.label}</T>
              <T v="small" c="textSecondary">
                {addressFull(address)}
              </T>
              {!!address.instructions && (
                <T v="small" c="textTertiary" style={{ marginTop: 4 }}>
                  Note for driver: {address.instructions}
                </T>
              )}
            </View>
          ) : (
            <Button label="Add an address" variant="secondary" size="md" icon="add" onPress={() => router.push('/address-form')} />
          )}
        </Section>

        {!!outside && <Notice tone="danger" title="Outside pickup area" text={'Choose an address in ' + laundry.serviceZips?.join(', ') + '.'} />}
        {!!laundry.serviceRules && <Notice title="Service rules" text={laundry.serviceRules} />}
        {laundry.expressAvailable && (
          <Section icon="flash-outline" title="Speed">
            <View style={{ gap: spacing.sm }}>
              <OptionCard title={`Standard · ${turnaroundLabel(laundry.turnaroundHrs)}`} subtitle="Included in the price" selected={speed === 'standard'} onPress={() => setSpeed('standard')} />
              <OptionCard title={`Express · ${laundry.expressHrs} hours`} subtitle={`Priority handling, +${money(laundry.expressFeeCents)}`} selected={speed === 'express'} onPress={() => setSpeed('express')} />
            </View>
          </Section>
        )}

        <Section icon="arrow-up-circle-outline" title="Pickup window">
          <SlotPicker days={pickDays} value={effectivePickup} onChange={setPickup} />
        </Section>

        <Section icon="arrow-down-circle-outline" title="Delivery window">
          <SlotPicker days={delDays} value={effectiveDelivery} onChange={setDelivery} />
          <T v="caption" c="textTertiary">
            Allow at least {turnaround} hours after the pickup window ends. {checkCapacity && !allowSameDay ? 'Same-day return is unavailable for this pickup.' : 'Choose an available return window.'}
          </T>
        </Section>

        <Section icon="options-outline" title="Care preferences" action="Edit" onAction={() => setSheet('prefs')}>
          <Row gap={6} style={{ flexWrap: 'wrap' }}>
            {carePrefsSummary(carePrefs).map((s) => (
              <Badge key={s} label={s} />
            ))}
          </Row>
          {!!carePrefs.notes && (
            <T v="small" c="textSecondary">
              “{carePrefs.notes}”
            </T>
          )}
        </Section>

        <Section icon="heart-outline" title="Tip your driver">
          <Row gap={spacing.sm}>
            {TIPS.map((t) => (
              <View key={t} style={{ flex: 1 }}>
                <Tap
                  onPress={() => setTip(t)}
                  feedback="select"
                  accessibilityLabel={t ? `Tip ${money(t)}` : 'No tip'}
                  accessibilityState={{ selected: tip === t }}
                  style={{ height: 46, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: tip === t ? colors.primary : colors.border, backgroundColor: tip === t ? colors.primarySoft : colors.card }}>
                  <T v="smallBold" c={tip === t ? 'onPrimarySoft' : 'text'}>
                    {t ? `$${t / 100}` : 'None'}
                  </T>
                </Tap>
              </View>
            ))}
          </Row>
          <T v="caption" c="textTertiary">
            Optional. 100% of your tip goes to your driver. You can add more after delivery.
          </T>
        </Section>

        <Section icon="pricetag-outline" title="Promo & credit">
          {promo ? (
            <Row between style={{ backgroundColor: colors.successSoft, borderRadius: radius.md, padding: spacing.md }}>
              <View style={{ flex: 1 }}>
                <T v="smallBold">{promo} applied</T>
                <T v="caption" c="textSecondary">
                  {PROMOS[promo].label}
                </T>
              </View>
              <Tap onPress={() => setPromo(undefined)} feedback={false} hitSlop={12} accessibilityLabel="Remove promo code">
                <T v="smallBold" c="danger">
                  Remove
                </T>
              </Tap>
            </Row>
          ) : (
            <Row gap={spacing.sm} center={false}>
              <View style={{ flex: 1 }}>
                <Field value={promoInput} onChangeText={(t) => (setPromoInput(t), setPromoError(''))} placeholder="Promo code" autoCapitalize="characters" autoCorrect={false} error={promoError} onSubmitEditing={applyPromo} returnKeyType="done" />
              </View>
              <Button label="Apply" variant="secondary" full={false} disabled={!promoInput.trim()} onPress={applyPromo} style={{ height: 54 }} />
            </Row>
          )}
          {isFirstOrder && !promo && <Chip small label="Try FRESH20 for 20% off" icon="sparkles" onPress={() => setPromoInput('FRESH20')} />}
          {user.creditCents > 0 && (
            <Row between>
              <View style={{ flex: 1 }}>
                <T v="title">Use {money(user.creditCents)} credit</T>
                <T v="caption" c="textTertiary">
                  Applied before tip
                </T>
              </View>
              <Toggle value={useCredit} onChange={setUseCredit} label="Use account credit" />
            </Row>
          )}
        </Section>

        <Section icon="card-outline" title="Payment">
          {config.stripe && (
            <PayOption icon="lock-closed" title="Pay online" subtitle="Secure checkout by Stripe" selected={payMode === 'stripe'} onPress={() => setPayChoice('stripe')}>
              <MethodBadges methods={config.methods} />
            </PayOption>
          )}
          {config.demo && (
            <PayOption
              icon="card"
              title={payment ? `${brandLabel[payment.brand]} •••• ${payment.last4}` : 'Test card'}
              subtitle={config.stripe || config.cash ? 'Test card · no real money moves' : payment ? `Expires ${payment.exp}` : 'Add a card to pay'}
              selected={payMode === 'demo'}
              onPress={() => (payment ? setPayChoice('demo') : router.push('/payments'))}
              right={
                payMode === 'demo' && user.payments.length > 0 ? (
                  <Tap onPress={() => setSheet('payment')} feedback={false} hitSlop={12} accessibilityLabel="Change test card">
                    <T v="smallBold" c="primary">
                      Change
                    </T>
                  </Tap>
                ) : undefined
              }
            />
          )}
          {config.cash && (
            <PayOption
              icon="cash-outline"
              title="Cash on delivery"
              subtitle={cashAllowed ? 'Pay your driver when your laundry comes back' : `Available for orders up to ${money(config.cashMaxCents)}`}
              selected={payMode === 'cash'}
              disabled={!cashAllowed}
              onPress={() => setPayChoice('cash')}
            />
          )}
          {!modes.length && <Notice icon="alert-circle-outline" tone="warning" text="Payments are paused right now. Please try again a little later." />}
          {config.stripe && config.mode === 'test' && payMode === 'stripe' && (
            <T v="caption" c="textTertiary">
              Test mode: use card 4242 4242 4242 4242 with any future date and CVC. No real money moves.
            </T>
          )}
        </Section>

        <Card>
          <T v="h3" accessibilityRole="header" style={{ marginBottom: spacing.sm }}>
            Summary
          </T>
          {lines.map((l) => (
            <PriceRow key={l.itemId} label={`${l.unit === 'lb' ? `${l.qty} lb` : `${l.qty} ×`} ${l.name}`} value={`${l.unit === 'lb' ? '~' : ''}${money(l.priceCents * l.qty)}`} />
          ))}
          <Divider style={{ marginVertical: spacing.sm }} />
          <PriceRow label={hasWeight ? 'Estimated subtotal' : 'Subtotal'} value={money(pricing.subtotalCents)} />
          {pricing.expressFeeCents > 0 && <PriceRow label="Express" value={money(pricing.expressFeeCents)} />}
          <PriceRow label="Pickup & delivery" value={pricing.deliveryFeeCents ? money(pricing.deliveryFeeCents) : 'Free'} tone={pricing.deliveryFeeCents ? undefined : 'success'} />
          <PriceRow label="Service fee" value={money(pricing.serviceFeeCents)} hint={`${Math.round(Business.serviceFeeRate * 100)}% of subtotal, capped at ${money(Business.serviceFeeMaxCents)}. Covers support and garment protection.`} />
          {pricing.discountCents > 0 && <PriceRow label={`Promo ${promo}`} value={`-${money(pricing.discountCents)}`} tone="success" />}
          {pricing.creditCents > 0 && <PriceRow label="Credit" value={`-${money(pricing.creditCents)}`} tone="success" />}
          <PriceRow label="Estimated tax" value={money(pricing.taxCents)} />
          {pricing.tipCents > 0 && <PriceRow label="Driver tip" value={money(pricing.tipCents)} />}
          <Divider style={{ marginVertical: spacing.sm }} />
          <PriceRow label={hasWeight ? 'Estimated total' : 'Total'} value={money(pricing.totalCents)} bold />
        </Card>

        <Notice icon="shield-checkmark-outline" tone="primary" title="Covered by Garment Protection" text={`Up to ${money(Business.damageCapCentsPerGarment)} per garment and ${money(Business.damageCapCentsPerOrder)} per order. Free cancellation until your driver is on the way.`} />
      </View>
      <Gap />

      <Sheet visible={sheet === 'address'} onClose={() => setSheet(null)} title="Choose an address">
        <View style={{ gap: spacing.md }}>
          {user.addresses.map((a) => (
            <OptionCard key={a.id} title={a.label} subtitle={addressFull(a)} selected={a.id === address?.id} onPress={() => (setAddressId(a.id), setSheet(null))} />
          ))}
          <Button label="Add a new address" variant="secondary" icon="add" onPress={() => (setSheet(null), router.push('/address-form'))} />
        </View>
      </Sheet>

      <Sheet visible={sheet === 'payment'} onClose={() => setSheet(null)} title="Payment method">
        <View style={{ gap: spacing.md }}>
          {user.payments.map((p) => (
            <OptionCard key={p.id} icon="card-outline" title={`${brandLabel[p.brand]} •••• ${p.last4}`} subtitle={`Expires ${p.exp}`} selected={p.id === payment?.id} onPress={() => (setPaymentId(p.id), setSheet(null))} />
          ))}
          <Button label="Manage payment methods" variant="secondary" icon="card-outline" onPress={() => (setSheet(null), router.push('/payments'))} />
        </View>
      </Sheet>

      <Sheet visible={sheet === 'prefs'} onClose={() => setSheet(null)} title="Care preferences" subtitle="For this order only. Change your defaults in Account." footer={<Button label="Done" onPress={() => setSheet(null)} />}>
        <CarePrefsEditor value={carePrefs} onChange={setPrefs} />
      </Sheet>
    </Screen>
  );
}
