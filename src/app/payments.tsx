import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Sheet, confirm, toast } from '@/components/overlays';
import { MethodBadges } from '@/components/PaymentMethods';
import { Badge, Button, Card, EmptyState, Field, Header, IconName, Notice, Row, Screen, SectionTitle, T } from '@/components/ui';
import { ONLINE_METHODS, brandLabel, digits } from '@/lib/format';
import { SavedMethod, listSavedMethods, removeSavedMethod } from '@/lib/payments';
import type { CardBrand, PaymentMethod } from '@/lib/types';
import { useApp, useCurrentUser } from '@/store';
import { fonts, radius, spacing, useTheme } from '@/theme';

const DEMO_NOTICE = 'Test cards are for trying the app. No real charges are made and card numbers are never stored.';

const SHORT: Record<CardBrand, string> = { visa: 'VISA', mastercard: 'MC', amex: 'AMEX', discover: 'DISC' };

function detectBrand(num: string): CardBrand | undefined {
  if (/^4/.test(num)) return 'visa';
  if (/^3[47]/.test(num)) return 'amex';
  if (/^(5[1-5]|2[2-7])/.test(num)) return 'mastercard';
  if (/^(6011|65|64[4-9])/.test(num)) return 'discover';
  return undefined;
}

function luhn(num: string) {
  let sum = 0;
  let double = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let d = Number(num[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return num.length >= 13 && sum % 10 === 0;
}

const formatNumber = (raw: string) => {
  const d = digits(raw).slice(0, 19);
  if (/^3[47]/.test(d)) return [d.slice(0, 4), d.slice(4, 10), d.slice(10, 15)].filter(Boolean).join(' ');
  return d.replace(/(.{4})/g, '$1 ').trim();
};

const formatExp = (raw: string) => {
  const d = digits(raw).slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
};

function expiryError(exp: string) {
  const m = /^(\d{2})\/(\d{2})$/.exec(exp);
  if (!m) return 'Use MM/YY.';
  const month = Number(m[1]);
  const year = 2000 + Number(m[2]);
  if (month < 1 || month > 12) return 'Enter a valid month.';
  const now = new Date();
  if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) return 'This card has expired.';
  return '';
}

function BrandMark({ brand }: { brand: CardBrand }) {
  const { colors } = useTheme();
  return (
    <View accessible={false} style={{ width: 54, height: 38, borderRadius: radius.sm, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
      <T v="caption" c="onInk" allowFontScaling={false} style={{ fontFamily: fonts.extrabold, letterSpacing: 0.6 }}>
        {SHORT[brand]}
      </T>
    </View>
  );
}

const EMPTY = { number: '', exp: '', cvc: '', holder: '' };

export default function Payments() {
  const { colors } = useTheme();
  const user = useCurrentUser();
  const addPayment = useApp((s) => s.addPayment);
  const removePayment = useApp((s) => s.removePayment);
  const setDefaultPayment = useApp((s) => s.setDefaultPayment);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ ...EMPTY });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const config = useApp((s) => s.paymentConfig);
  const [saved, setSaved] = useState<SavedMethod[] | null>(null);
  const [savedError, setSavedError] = useState('');
  const [reload, setReload] = useState(0);

  // Cards and wallets saved by Stripe at checkout. Crisply never sees the numbers.
  useEffect(() => {
    if (!config.stripe) return;
    let live = true;
    listSavedMethods().then(
      (m) => live && (setSaved(m), setSavedError('')),
      (e: Error) => live && setSavedError(e.message),
    );
    return () => {
      live = false;
    };
  }, [config.stripe, reload]);

  if (!user) return null;

  const openSheet = () => {
    setF({ ...EMPTY, holder: user.name });
    setErrors({});
    setOpen(true);
  };
  const close = () => {
    // The typed card number only ever lives in this component's state and is wiped here.
    setF({ ...EMPTY });
    setOpen(false);
  };

  const set = (k: keyof typeof f) => (v: string) => {
    const value = k === 'number' ? formatNumber(v) : k === 'exp' ? formatExp(v) : k === 'cvc' ? digits(v).slice(0, 4) : v;
    setF((p) => ({ ...p, [k]: value }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };

  const num = digits(f.number);
  const brand = detectBrand(num);

  const submit = () => {
    const e: Record<string, string> = {};
    if (!brand) e.number = 'We accept Visa, Mastercard, American Express and Discover.';
    else if (!luhn(num) || (brand === 'amex' ? num.length !== 15 : num.length < 16)) e.number = 'That card number does not look right. Please check it.';
    const expErr = expiryError(f.exp);
    if (expErr) e.exp = expErr;
    if (f.cvc.length !== (brand === 'amex' ? 4 : 3)) e.cvc = brand === 'amex' ? '4 digits on the front.' : '3 digits on the back.';
    if (f.holder.trim().length < 2) e.holder = 'Enter the name on the card.';
    setErrors(e);
    if (Object.keys(e).length || !brand) return;
    // Only non-sensitive display details are kept. The number and security code are discarded.
    addPayment({ brand, last4: num.slice(-4), exp: f.exp, holder: f.holder.trim() });
    close();
    toast(`${brandLabel[brand]} ending ${num.slice(-4)} added`);
  };

  const removeSaved = async (m: SavedMethod) => {
    const yes = await confirm({ title: 'Remove this payment method?', message: `${m.label ?? 'This method'} will no longer be used for top-ups or tips. You can add it again at checkout.`, confirmLabel: 'Remove', destructive: true, icon: 'card-outline' });
    if (!yes) return;
    try {
      await removeSavedMethod(m.id);
      toast('Payment method removed');
      setReload((n) => n + 1);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const remove = async (p: PaymentMethod) => {
    const yes = await confirm({ title: 'Remove this card?', message: `${brandLabel[p.brand]} ending ${p.last4} will be removed from your account.`, confirmLabel: 'Remove card', destructive: true, icon: 'card-outline' });
    if (!yes) return;
    removePayment(p.id);
    toast('Card removed');
  };

  return (
    <Screen header={<Header title="Payment methods" />} footer={config.demo && user.payments.length ? <Button label="Add a test card" icon="add" onPress={openSheet} /> : undefined}>
      {config.stripe && (
        <View style={{ gap: spacing.md, marginTop: spacing.sm }}>
          <Notice
            icon="shield-checkmark-outline"
            tone="info"
            title="Secure payments by Stripe"
            text="You pay on Stripe's secure page. Crisply never sees or stores your card number. A card or wallet you use is saved by Stripe for weigh-in top-ups and tips."
          />
          <Card style={{ gap: spacing.md }}>
            <T v="h3" accessibilityRole="header">
              Ways to pay online
            </T>
            <MethodBadges methods={config.methods} />
            {config.cash && (
              <T v="small" c="textSecondary">
                You can also pay in cash at delivery.
              </T>
            )}
          </Card>
          <SectionTitle title="Saved with Stripe" />
          {saved === null && !savedError ? (
            <ActivityIndicator />
          ) : savedError ? (
            <Notice icon="alert-circle-outline" tone="warning" text={savedError} />
          ) : saved && saved.length === 0 ? (
            <T v="small" c="textSecondary">
              Nothing saved yet. Your card or wallet is saved securely the first time you pay online.
            </T>
          ) : (
            saved?.map((m) => {
              const icon = (ONLINE_METHODS.find((x) => x.key === m.type)?.icon ?? 'card-outline') as IconName;
              return (
                <Card key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                  <Ionicons name={icon} size={22} color={colors.text} />
                  <View style={{ flex: 1 }}>
                    <T v="title">{m.label ?? 'Payment method'}</T>
                    {!!m.exp && (
                      <T v="small" c="textSecondary">
                        Expires {m.exp}
                      </T>
                    )}
                  </View>
                  <Button label="Remove" size="sm" variant="danger" full={false} accessibilityLabel={`Remove ${m.label ?? 'payment method'}`} onPress={() => removeSaved(m)} />
                </Card>
              );
            })
          )}
        </View>
      )}

      {config.demo && (
        <>
          {config.stripe && <SectionTitle title="Test cards" />}
          <View style={{ marginTop: spacing.sm }}>
            <Notice icon="flask-outline" tone="info" text={DEMO_NOTICE} />
          </View>

          {user.payments.length === 0 ? (
            <EmptyState icon="card-outline" title="No test cards" body="Add a test card to try booking a pickup. No real money moves." action="Add a test card" onAction={openSheet} />
          ) : (
            <View style={{ gap: spacing.md, marginTop: spacing.lg }}>
              {user.payments.map((p) => {
                const isDefault = p.id === user.defaultPaymentId;
                return (
                  <Card key={p.id} style={{ gap: spacing.md }}>
                    <View accessible accessibilityLabel={`${brandLabel[p.brand]} ending ${p.last4}, expires ${p.exp}${isDefault ? ', default' : ''}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                      <BrandMark brand={p.brand} />
                      <View style={{ flex: 1 }}>
                        <Row gap={spacing.sm}>
                          <T v="h3">
                            {brandLabel[p.brand]} •••• {p.last4}
                          </T>
                          {isDefault && <Badge label="Default" tone="primary" icon="checkmark" />}
                        </Row>
                        <T v="small" c="textSecondary">
                          Expires {p.exp} · {p.holder}
                        </T>
                      </View>
                    </View>
                    <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
                      {!isDefault && (
                        <Button
                          label="Make default"
                          size="sm"
                          variant="secondary"
                          full={false}
                          accessibilityLabel={`Make ${brandLabel[p.brand]} ending ${p.last4} the default card`}
                          onPress={() => {
                            setDefaultPayment(p.id);
                            toast('Default card updated');
                          }}
                        />
                      )}
                      <Button label="Remove" size="sm" variant="danger" icon="trash-outline" full={false} accessibilityLabel={`Remove ${brandLabel[p.brand]} ending ${p.last4}`} onPress={() => remove(p)} />
                    </Row>
                  </Card>
                );
              })}
            </View>
          )}
        </>
      )}

      {!config.stripe && !config.demo && (
        <View style={{ marginTop: spacing.sm }}>
          <Notice icon="cash-outline" tone="info" text={config.cash ? 'Orders are paid in cash at delivery.' : 'Payments are paused right now.'} />
        </View>
      )}

      <Sheet visible={open} onClose={close} title="Add a card" subtitle="Used for pickups you book. Charged only after weighing." footer={<Button label="Save card" onPress={submit} />}>
        <View style={{ gap: spacing.lg, paddingBottom: spacing.md }}>
          <Field
            label="Card number"
            icon="card-outline"
            value={f.number}
            onChangeText={set('number')}
            placeholder="1234 5678 9012 3456"
            keyboardType="number-pad"
            autoComplete="cc-number"
            textContentType="creditCardNumber"
            error={errors.number}
            right={brand ? <Badge label={brandLabel[brand]} tone="primary" /> : undefined}
          />
          <Row gap={spacing.md} center={false}>
            <View style={{ flex: 1 }}>
              <Field label="Expiry" value={f.exp} onChangeText={set('exp')} placeholder="MM/YY" keyboardType="number-pad" autoComplete="cc-exp" maxLength={5} error={errors.exp} />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Security code" value={f.cvc} onChangeText={set('cvc')} placeholder={brand === 'amex' ? '4 digits' : '3 digits'} keyboardType="number-pad" autoComplete="cc-csc" secure maxLength={4} error={errors.cvc} />
            </View>
          </Row>
          <Field label="Name on card" icon="person-outline" value={f.holder} onChangeText={set('holder')} autoCapitalize="words" autoComplete="cc-name" error={errors.holder} />
          <Notice icon="lock-closed-outline" tone="neutral" text="Only the card brand, last four digits and expiry are saved on this device. The full number and security code are discarded as soon as you tap Save." />
        </View>
      </Sheet>
    </Screen>
  );
}
