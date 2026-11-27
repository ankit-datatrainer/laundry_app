/** Super admin > Payments: connect Stripe, choose how customers pay, and follow the money. */
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';

import { AdminState, KV } from '@/components/admin-ui';
import { confirm, toast } from '@/components/overlays';
import { Badge, Button, Card, Divider, Field, Gap, Header, IconButton, IconName, Notice, Row, Screen, SectionTitle, T, haptic } from '@/components/ui';
import { AdminPaymentRow, AdminPaymentSettings, admin, useAdminQuery } from '@/lib/admin';
import { friendlyError } from '@/lib/cloud';
import { ONLINE_METHODS, money, shortDate, timeAgo } from '@/lib/format';
import { adminStripe, siteOrigin } from '@/lib/payments';
import type { OnlineMethod } from '@/lib/types';
import { ThemeColors, radius, spacing, typography, useTheme } from '@/theme';

type Tone = 'info' | 'success' | 'warning' | 'danger' | 'neutral';
type Busy = 'connect' | 'check' | 'disconnect' | 'save' | null;
type SavePatch = Parameters<typeof admin.savePaymentSettings>[0];

/** Unsaved edits on top of the saved settings. A key left undefined shows the saved value. */
interface Draft {
  stripeEnabled?: boolean;
  cashEnabled?: boolean;
  demoEnabled?: boolean;
  /** Dollars, as typed. */
  cashMax?: string;
  siteUrl?: string;
  methods?: Partial<Record<OnlineMethod, boolean>>;
}

/** What the screen shows: saved settings with the draft applied. */
interface Current {
  stripeEnabled: boolean;
  cashEnabled: boolean;
  demoEnabled: boolean;
  cashMax: string;
  siteUrl: string;
  methods: Record<OnlineMethod, boolean>;
}

const EXAMPLE_SITE = 'https://crisply.nabulsi.tech';
const SITE_ERROR = `Enter the address like ${EXAMPLE_SITE}`;
/** Apple Pay and Google Pay are card wallets: Stripe only offers them while cards are on. */
const WALLETS: OnlineMethod[] = ['apple_pay', 'google_pay'];
const STEPS = [
  'Create or open your Stripe account at dashboard.stripe.com.',
  'Go to Developers > API keys and copy the Secret key. Use the test key (sk_test_…) first.',
  'Paste it here and press Connect. Crisply sets up the webhook and payment methods in Stripe for you.',
];
const TONE_FG: Record<Tone, keyof ThemeColors> = { neutral: 'textSecondary', info: 'info', success: 'success', warning: 'warning', danger: 'danger' };
const TONE_BG: Record<Tone, keyof ThemeColors> = { neutral: 'muted', info: 'infoSoft', success: 'successSoft', warning: 'warningSoft', danger: 'dangerSoft' };
const METHOD_ICON: Record<string, IconName> = {
  card: 'card-outline',
  apple_pay: 'logo-apple',
  google_pay: 'logo-google',
  cashapp: 'cash-outline',
  amazon_pay: 'logo-amazon',
  link: 'link-outline',
  cash: 'cash-outline',
};

const recentPayments = () => admin.payments(50);

/* -------------------------------- helpers -------------------------------- */

/** "crisply.app/anything" becomes "https://crisply.app". Empty stays empty; null means it is not a usable address. */
function normalizeSite(input: string): string | null {
  const t = input.trim();
  if (!t) return '';
  const m = /^(?:(https?):\/\/)?([^/\s?#]+)(?:[/?#].*)?$/i.exec(t);
  if (!m) return null;
  const proto = (m[1] ?? 'https').toLowerCase();
  const host = m[2].toLowerCase();
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  if (!/^[a-z0-9.-]+(:\d+)?$/.test(host) || (!local && !host.includes('.'))) return null;
  if (proto === 'http' && !local) return null;
  return `${proto}://${host}`;
}

/** "250", "250.5" or ".5" in cents, or null. */
function parseDollars(text: string): number | null {
  const t = text.trim();
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

const dollarText = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));

function withDraft(s: AdminPaymentSettings, d: Draft): Current {
  return {
    stripeEnabled: s.connected && (d.stripeEnabled ?? s.stripeEnabled),
    cashEnabled: d.cashEnabled ?? s.cashEnabled,
    demoEnabled: d.demoEnabled ?? s.demoEnabled,
    cashMax: d.cashMax ?? dollarText(s.cashMaxCents),
    // The connect form suggests this website; once connected, an empty value is left for the admin to fill in.
    siteUrl: d.siteUrl ?? (s.siteUrl || (s.connected ? '' : siteOrigin())),
    methods: Object.fromEntries(ONLINE_METHODS.map((m) => [m.key, (d.methods?.[m.key] ?? s.methods?.[m.key]) !== false])) as Record<OnlineMethod, boolean>,
  };
}

/** Only what differs from the saved settings, plus field errors. */
function buildPatch(s: AdminPaymentSettings, d: Draft, cur: Current) {
  const patch: SavePatch = {};
  const errors: { cashMax?: string; siteUrl?: string } = {};
  if (cur.stripeEnabled !== s.stripeEnabled) patch.stripeEnabled = cur.stripeEnabled;
  if (cur.cashEnabled !== s.cashEnabled) patch.cashEnabled = cur.cashEnabled;
  if (cur.demoEnabled !== s.demoEnabled) patch.demoEnabled = cur.demoEnabled;
  if (d.cashMax !== undefined && cur.cashEnabled) {
    const cents = parseDollars(d.cashMax);
    if (cents === null || cents > 100000) errors.cashMax = 'Enter an amount from $0 to $1,000.';
    else if (cents !== s.cashMaxCents) patch.cashMaxCents = cents;
  }
  if (d.siteUrl !== undefined) {
    const site = normalizeSite(d.siteUrl);
    if (site === null) errors.siteUrl = SITE_ERROR;
    // The server keeps the saved address when it gets an empty one, so it cannot be cleared.
    else if (!site && s.siteUrl) errors.siteUrl = 'Enter the website address.';
    else if (site && site !== s.siteUrl) patch.siteUrl = site;
  }
  const methods = ONLINE_METHODS.filter((m) => cur.methods[m.key] !== (s.methods?.[m.key] !== false));
  if (methods.length) patch.methods = Object.fromEntries(methods.map((m) => [m.key, cur.methods[m.key]]));
  return { patch, errors };
}

/** One payment as the admin should read it. */
function paymentState(p: Pick<AdminPaymentRow, 'provider' | 'status' | 'capturedCents' | 'refundedCents' | 'failureMessage'>): { label: string; tone: Tone } {
  if (p.provider === 'cash') return p.capturedCents > 0 ? { label: 'Cash collected', tone: 'success' } : { label: 'Cash due', tone: 'warning' };
  if (p.refundedCents > 0) return p.refundedCents >= p.capturedCents ? { label: 'Refunded', tone: 'neutral' } : { label: 'Partly refunded', tone: 'info' };
  if (p.status === 'requires_capture') return { label: 'Held', tone: 'info' };
  if (p.status === 'succeeded') return { label: 'Captured', tone: 'success' };
  if (p.status === 'processing') return { label: 'Processing', tone: 'warning' };
  if (p.status === 'canceled') return p.failureMessage ? { label: 'Failed', tone: 'danger' } : { label: 'Released', tone: 'neutral' };
  if (p.failureMessage) return { label: 'Failed', tone: 'danger' };
  return { label: 'Waiting', tone: 'warning' };
}

const shownAmount = (p: AdminPaymentRow) => (p.capturedCents > 0 ? p.capturedCents : p.capturableCents > 0 ? p.capturableCents : p.amountCents);
const methodName = (p: AdminPaymentRow) => (p.provider === 'cash' ? 'Cash' : p.methodLabel || 'Card or wallet');
const ago = (ts: number) => {
  const t = timeAgo(ts);
  return t === 'Just now' ? 'just now' : t;
};
const openUrl = (url: string) => {
  Linking.openURL(url).catch(() => toast('Could not open the link', 'error'));
};

/* ------------------------------- components ------------------------------- */

function IconChip({ icon, tone = 'neutral', size = 40 }: { icon: IconName; tone?: Tone; size?: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: colors[TONE_BG[tone]], alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={Math.round(size * 0.48)} color={tone === 'neutral' ? colors.text : colors[TONE_FG[tone]]} />
    </View>
  );
}

/** A settings row with a switch. Same look as the shared Toggle, plus a disabled state. */
function SwitchRow({ icon, title, subtitle, value, onChange, disabled }: { icon: IconName; title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <Row gap={spacing.md} style={{ minHeight: 64, paddingVertical: spacing.sm }}>
      <View style={{ opacity: disabled ? 0.5 : 1 }}>
        <IconChip icon={icon} />
      </View>
      <View style={{ flex: 1, opacity: disabled ? 0.6 : 1 }}>
        <T v="title">{title}</T>
        {!!subtitle && (
          <T v="small" c="textSecondary">
            {subtitle}
          </T>
        )}
      </View>
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={(v) => {
          haptic('select');
          onChange(v);
        }}
        accessibilityLabel={title}
        accessibilityHint={subtitle}
        trackColor={{ false: colors.mutedStrong, true: colors.primary }}
        thumbColor={Platform.OS === 'android' ? colors.onBadge : undefined}
        ios_backgroundColor={colors.mutedStrong}
        {...(Platform.OS === 'web' ? ({ activeThumbColor: colors.onBadge } as object) : {})}
      />
    </Row>
  );
}

/** The secret key input. Unlike the shared Field it has no "show" button, so the key never appears on screen. */
function SecretKeyField({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <T v="smallBold" c="textSecondary">
        Secret key
      </T>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          minHeight: 54,
          borderRadius: radius.lg,
          paddingHorizontal: spacing.lg,
          backgroundColor: colors.card,
          borderWidth: 1.5,
          borderColor: error ? colors.danger : focused ? colors.primary : colors.border,
        }}>
        <Ionicons name="key-outline" size={18} color={colors.textTertiary} />
        <TextInput
          value={value}
          onChangeText={onChange}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          textContentType="none"
          importantForAutofill="no"
          spellCheck={false}
          placeholder="sk_test_…"
          placeholderTextColor={colors.textTertiary}
          selectionColor={colors.primary}
          accessibilityLabel="Stripe secret key"
          maxFontSizeMultiplier={1.3}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[typography.bodyMedium, { flex: 1, color: colors.text, paddingVertical: 0, minHeight: 50 }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
        />
      </View>
      <T v="caption" c={error ? 'danger' : 'textTertiary'} accessibilityLiveRegion={error ? 'polite' : 'none'}>
        {error || 'Stored encrypted on the server. The app only ever shows its first and last letters.'}
      </T>
    </View>
  );
}

function SetupSteps() {
  const { colors } = useTheme();
  return (
    <View style={{ gap: spacing.md }}>
      {STEPS.map((step, i) => (
        <Row key={step} gap={spacing.md} center={false} accessible accessibilityLabel={`Step ${i + 1}. ${step}`}>
          <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            <T v="smallBold" c="onPrimarySoft">
              {i + 1}
            </T>
          </View>
          <T v="small" style={{ flex: 1, paddingTop: 3 }}>
            {step}
          </T>
        </Row>
      ))}
      <Button label="Open Stripe API keys" variant="secondary" size="sm" icon="open-outline" full={false} onPress={() => openUrl('https://dashboard.stripe.com/test/apikeys')} />
    </View>
  );
}

/** Small stat tile (MiniStat look) with a tone, so problems stand out. */
function PayTile({ icon, label, value, tone = 'neutral', sub }: { icon: IconName; label: string; value: string; tone?: Tone; sub?: string }) {
  const { colors } = useTheme();
  const alert = tone === 'danger';
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}${sub ? `, ${sub}` : ''}`}
      style={{
        flex: 1,
        minWidth: '45%',
        backgroundColor: colors.card,
        borderRadius: radius.lg,
        padding: spacing.md,
        gap: 6,
        borderWidth: alert ? 1 : StyleSheet.hairlineWidth,
        borderColor: alert ? colors.danger : colors.border,
      }}>
      <Row gap={6} center={false}>
        <View style={{ width: 22, height: 22, borderRadius: 7, backgroundColor: colors[TONE_BG[tone]], alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={13} color={colors[TONE_FG[tone]]} />
        </View>
        <T v="caption" c="textSecondary" numberOfLines={2} style={{ flex: 1, paddingTop: 3 }}>
          {label}
        </T>
      </Row>
      <T v="h3" c={alert ? 'danger' : 'text'} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </T>
      {!!sub && (
        <T v="caption" c="textTertiary" numberOfLines={1}>
          {sub}
        </T>
      )}
    </View>
  );
}

function PaymentListRow({ p, first }: { p: AdminPaymentRow; first: boolean }) {
  const { colors } = useTheme();
  const state = paymentState(p);
  const amount = money(shownAmount(p));
  const test = p.provider === 'stripe' && !p.livemode;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/admin-order/[id]', params: { id: p.orderId } })}
      accessibilityRole="button"
      accessibilityLabel={`${methodName(p)}, order ${p.number}, ${p.customerName}, ${amount}, ${state.label}, ${timeAgo(p.createdAt)}${test ? ', test payment' : ''}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        minHeight: 68,
        paddingVertical: spacing.sm,
        paddingHorizontal: spacing.lg,
        borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
        borderTopColor: colors.border,
        opacity: pressed ? 0.6 : 1,
      })}>
      <IconChip icon={METHOD_ICON[p.provider === 'cash' ? 'cash' : (p.methodType ?? 'card')] ?? 'card-outline'} size={36} />
      <View style={{ flex: 1, gap: 1 }}>
        <T v="title" numberOfLines={1}>
          {methodName(p)}
        </T>
        <T v="small" c="textSecondary" numberOfLines={1}>
          {p.number} · {p.customerName}
        </T>
        <T v="caption" c="textTertiary" numberOfLines={1}>
          {timeAgo(p.createdAt)}
          {test ? ' · Test' : ''}
        </T>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <T v="smallBold">{amount}</T>
        <Badge label={state.label} tone={state.tone} />
      </View>
    </Pressable>
  );
}

/* --------------------------------- screen --------------------------------- */

export default function AdminPayments() {
  const settingsQ = useAdminQuery(admin.paymentSettings);
  const paymentsQ = useAdminQuery(recentPayments);
  const [draft, setDraft] = useState<Draft>({});
  const [secretKey, setSecretKey] = useState('');
  const [keyError, setKeyError] = useState('');
  const [replacing, setReplacing] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState<Busy>(null);

  const s = settingsQ.data;
  const reloadAll = () => {
    void settingsQ.refresh();
    void paymentsQ.refresh();
  };
  const header = <Header title="Payments" subtitle="Stripe, cash on delivery and test cards" right={<IconButton name="refresh" label="Refresh payments" onPress={reloadAll} />} />;

  if (s === undefined)
    return (
      <Screen header={header}>
        <AdminState loading={settingsQ.loading} error={settingsQ.error} onRetry={settingsQ.refresh} />
      </Screen>
    );

  if (s === null)
    return (
      <Screen header={header}>
        <Notice
          tone="warning"
          icon="construct-outline"
          title="Payments need a database update"
          text="In Supabase, open SQL Editor and run supabase/payments.sql (it is also inside supabase/setup.sql). Then come back to this screen."
        />
      </Screen>
    );

  const cur = withDraft(s, draft);
  const { patch, errors } = buildPatch(s, draft, cur);
  const changed = Object.keys(patch).length > 0;
  const allOff = !cur.stripeEnabled && !cur.cashEnabled && !cur.demoEnabled;
  const anyMethod = ONLINE_METHODS.some((m) => cur.methods[m.key] && (!WALLETS.includes(m.key) || cur.methods.card));
  const blocked = allOff || !anyMethod || !!errors.cashMax || !!errors.siteUrl;
  // A suggested address (this website) can be unusable too, e.g. http on a local network: say so, without blocking other saves.
  const siteError = errors.siteUrl ?? (normalizeSite(cur.siteUrl) === null ? SITE_ERROR : undefined);
  const showForm = !s.connected || replacing;
  const st = s.stats;
  const webhook = !s.webhookReady ? 'Not set up' : s.lastWebhookAt ? `Ready · last event ${ago(s.lastWebhookAt)}` : 'Ready · no events yet';

  const setFlag = (key: 'stripeEnabled' | 'cashEnabled' | 'demoEnabled', v: boolean) => setDraft((d) => ({ ...d, [key]: v }));
  const setMethod = (key: OnlineMethod, v: boolean) => setDraft((d) => ({ ...d, methods: { ...d.methods, [key]: v } }));

  const connect = async () => {
    const key = secretKey.trim();
    if (/^pk_/.test(key)) return setKeyError('That is the publishable key. Copy the Secret key instead: it starts with sk_test_ or sk_live_.');
    if (!/^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/.test(key)) return setKeyError('Paste your Stripe secret key. It starts with sk_test_ (test mode) or sk_live_ (live mode).');
    const site = normalizeSite(cur.siteUrl);
    if (site === null) return;
    if (s.connected && s.mode === 'test' && key.includes('_live_')) {
      const yes = await confirm({
        title: 'Switch to live mode?',
        message: 'From now on customers pay real money. Turn off test cards before you launch.',
        confirmLabel: 'Use the live key',
        icon: 'flash-outline',
      });
      if (!yes) return;
    }
    setKeyError('');
    setBusy('connect');
    try {
      const res = await adminStripe.connect(key, site || undefined);
      setSecretKey('');
      setReplacing(false);
      setWarnings(res.warnings ?? []);
      await settingsQ.refresh();
      // The server switched these for us (first connection turns Stripe on and test cards off).
      setDraft((d) => ({ ...d, stripeEnabled: undefined, demoEnabled: undefined, siteUrl: undefined }));
      toast(`Connected to ${res.accountName || 'Stripe'} in ${res.mode === 'live' ? 'live' : 'test'} mode`);
    } catch (e) {
      setKeyError(friendlyError(e));
    }
    setBusy(null);
  };

  const check = async () => {
    setBusy('check');
    try {
      const res = await adminStripe.sync();
      const notes = res.warnings ?? [];
      setWarnings(notes);
      toast(notes.length ? 'Checked. Stripe needs a look' : 'Stripe connection is working', notes.length ? 'info' : 'success');
    } catch (e) {
      toast(friendlyError(e), 'error');
    }
    await settingsQ.refresh();
    setBusy(null);
  };

  const disconnect = async () => {
    const yes = await confirm({
      title: 'Disconnect Stripe?',
      message:
        'Customers can no longer pay online. Holds and payments already in Stripe stay there, but Crisply cannot capture, release or refund them until you connect again.',
      confirmLabel: 'Disconnect',
      destructive: true,
      icon: 'unlink-outline',
    });
    if (!yes) return;
    setBusy('disconnect');
    try {
      await adminStripe.disconnect();
      await settingsQ.refresh();
      setDraft((d) => ({ ...d, stripeEnabled: undefined, demoEnabled: undefined }));
      setReplacing(false);
      setWarnings([]);
      toast('Stripe disconnected');
    } catch (e) {
      toast(friendlyError(e), 'error');
    }
    setBusy(null);
  };

  const save = async () => {
    if (!changed || blocked) return;
    setBusy('save');
    try {
      await admin.savePaymentSettings(patch);
    } catch (e) {
      setBusy(null);
      toast(friendlyError(e), 'error');
      return;
    }
    let notes: string[] = [];
    if (s.connected) {
      try {
        notes = (await adminStripe.sync()).warnings ?? [];
      } catch (e) {
        notes = [`Saved, but Stripe could not be updated: ${friendlyError(e)}`];
      }
    }
    await settingsQ.refresh();
    setDraft({});
    setWarnings(notes);
    setBusy(null);
    toast(notes.length ? 'Payment settings saved. Stripe needs a look' : 'Payment settings saved', notes.length ? 'info' : 'success');
  };

  const siteField = (
    <Field
      label="Website address"
      value={cur.siteUrl}
      onChangeText={(t) => setDraft((d) => ({ ...d, siteUrl: t }))}
      placeholder={siteOrigin() || EXAMPLE_SITE}
      autoCapitalize="none"
      autoCorrect={false}
      keyboardType="url"
      icon="globe-outline"
      error={siteError}
      hint={`Stripe sends customers back here after paying, for example ${EXAMPLE_SITE}`}
    />
  );

  return (
    <Screen
      keyboard
      header={header}
      footer={<Button label="Save changes" variant="ink" icon="checkmark" loading={busy === 'save'} disabled={!changed || blocked || (!!busy && busy !== 'save')} onPress={save} />}>
      {!!settingsQ.error && <AdminState loading={false} error={settingsQ.error} onRetry={settingsQ.refresh} />}

      {/* ------------------------------ Stripe ------------------------------ */}
      <SectionTitle title="Stripe" style={{ marginTop: spacing.sm }} />
      <Card style={{ gap: spacing.lg }}>
        {s.connected && (
          <>
            <Row gap={spacing.md}>
              <IconChip icon="checkmark-circle-outline" tone="success" />
              <View style={{ flex: 1 }}>
                <T v="title" numberOfLines={1}>
                  {s.accountName || 'Stripe account'}
                </T>
                <T v="small" c="textSecondary" numberOfLines={1}>
                  {[s.accountCountry, s.connectedAt ? `Connected ${shortDate(s.connectedAt)}` : 'Connected'].filter(Boolean).join(' · ')}
                </T>
              </View>
            </Row>
            {s.mode === 'live' ? <Badge label="Live mode" tone="success" icon="flash-outline" /> : <Badge label="Test mode: no real money moves" tone="warning" icon="flask-outline" />}
            <View>
              <KV label="Secret key" value={s.secretKeyHint} />
              <Divider />
              <KV label="Webhook" value={webhook} tone={s.webhookReady ? 'success' : 'danger'} />
              <Divider />
              <KV label="Charges" value={s.chargesEnabled ? 'Enabled' : 'Not enabled yet'} tone={s.chargesEnabled ? 'success' : 'danger'} />
              <Divider />
              <KV label="Method choices" value={s.methodsSynced ? 'Saved in Stripe' : 'Not saved in Stripe'} tone={s.methodsSynced ? 'success' : 'danger'} />
            </View>
            {!s.chargesEnabled && s.mode === 'live' && <Notice tone="warning" icon="alert-circle-outline" text="Finish activating your Stripe account to accept live payments." />}
            {!replacing && siteField}
          </>
        )}

        {showForm && (
          <View style={{ gap: spacing.lg }}>
            {s.connected ? (
              <View style={{ gap: 4 }}>
                <T v="title" accessibilityRole="header">
                  Replace key
                </T>
                <T v="small" c="textSecondary">
                  Paste a new secret key, for example your live key (sk_live_…) when you are ready for real payments. Your other settings stay the same.
                </T>
              </View>
            ) : (
              <>
                <Row gap={spacing.md}>
                  <IconChip icon="card-outline" />
                  <View style={{ flex: 1 }}>
                    <T v="title">Stripe is not connected</T>
                    <T v="small" c="textSecondary">
                      Connect it to take cards, Apple Pay, Google Pay and more.
                    </T>
                  </View>
                </Row>
                <SetupSteps />
              </>
            )}
            <SecretKeyField value={secretKey} onChange={(t) => (setSecretKey(t), setKeyError(''))} error={keyError} />
            {siteField}
            <Button label="Connect Stripe" variant="ink" icon="link-outline" loading={busy === 'connect'} disabled={!!busy && busy !== 'connect'} onPress={connect} />
            {replacing && <Button label="Cancel" variant="secondary" size="md" disabled={busy === 'connect'} onPress={() => (setReplacing(false), setSecretKey(''), setKeyError(''))} />}
          </View>
        )}

        {warnings.length > 0 && <Notice tone="warning" icon="warning-outline" title="Stripe needs a look" text={warnings.join('\n\n')} />}

        {s.connected && !replacing && (
          <View style={{ gap: spacing.sm }}>
            <Button label="Check connection" variant="secondary" size="md" icon="pulse-outline" loading={busy === 'check'} disabled={!!busy && busy !== 'check'} onPress={check} />
            <Button label="Replace key" variant="secondary" size="md" icon="key-outline" disabled={!!busy} onPress={() => (setReplacing(true), setKeyError(''))} />
            <Button label="Disconnect" variant="danger" size="md" icon="unlink-outline" loading={busy === 'disconnect'} disabled={!!busy && busy !== 'disconnect'} onPress={disconnect} />
          </View>
        )}
      </Card>

      {/* ---------------------------- Ways to pay ---------------------------- */}
      <SectionTitle title="Ways to pay" />
      <Card style={{ paddingVertical: spacing.xs }}>
        <SwitchRow
          icon="card-outline"
          title="Online payment (Stripe)"
          subtitle={s.connected ? 'Cards and wallets through Stripe Checkout' : 'Connect Stripe first'}
          value={cur.stripeEnabled}
          disabled={!s.connected}
          onChange={(v) => setFlag('stripeEnabled', v)}
        />
        <Divider />
        <SwitchRow icon="cash-outline" title="Cash on delivery" subtitle="The driver collects cash at delivery" value={cur.cashEnabled} onChange={(v) => setFlag('cashEnabled', v)} />
        {cur.cashEnabled && (
          <View style={{ paddingBottom: spacing.md }}>
            <Field
              label="Cash limit per order"
              value={cur.cashMax}
              onChangeText={(t) => setDraft((d) => ({ ...d, cashMax: t.replace(/[^0-9.]/g, '') }))}
              keyboardType="decimal-pad"
              icon="logo-usd"
              placeholder="250"
              maxLength={7}
              error={errors.cashMax}
              hint="Bigger orders have to be paid another way. From $0 to $1,000."
            />
          </View>
        )}
        <Divider />
        <SwitchRow icon="flask-outline" title="Test cards (no real money)" subtitle="For trying the app. Turn off before launch." value={cur.demoEnabled} onChange={(v) => setFlag('demoEnabled', v)} />
      </Card>
      {allOff && (
        <View style={{ marginTop: spacing.md }}>
          <Notice tone="danger" icon="alert-circle-outline" text="Keep at least one way to pay switched on, or customers cannot place orders." />
        </View>
      )}
      {s.connected && s.mode === 'live' && cur.demoEnabled && (
        <View style={{ marginTop: spacing.md }}>
          <Notice tone="warning" icon="warning-outline" text="Test cards are on while Stripe is live, so anyone can place orders without paying. Turn them off before launch." />
        </View>
      )}

      {/* ----------------------- Online payment methods ----------------------- */}
      <SectionTitle title="Online payment methods" />
      <Card style={{ paddingVertical: spacing.xs }}>
        {ONLINE_METHODS.map((m, i) => {
          const needsCards = WALLETS.includes(m.key) && !cur.methods.card;
          return (
            <View key={m.key}>
              {i > 0 && <Divider />}
              <SwitchRow
                icon={m.icon as IconName}
                title={m.label}
                subtitle={needsCards ? 'Turn on cards first' : m.note}
                value={needsCards ? false : cur.methods[m.key]}
                disabled={needsCards}
                onChange={(v) => setMethod(m.key, v)}
              />
            </View>
          );
        })}
        <Divider />
        <T v="caption" c="textTertiary" style={{ paddingVertical: spacing.md }}>
          Apple Pay shows in Safari and on iPhone, Google Pay in Chrome and on Android. Cash App Pay and Amazon Pay show to US customers paying in dollars. A method also has to be
          available on your Stripe account (Stripe Dashboard &gt; Settings &gt; Payment methods).
        </T>
      </Card>
      {!anyMethod && (
        <View style={{ marginTop: spacing.md }}>
          <Notice tone="danger" icon="alert-circle-outline" text="Keep at least one online payment method on." />
        </View>
      )}

      {/* ------------------------------ Overview ------------------------------ */}
      <SectionTitle title="Overview" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <PayTile icon="lock-closed-outline" label="Held now" value={money(st.heldCents)} tone="info" />
        <PayTile icon="trending-up-outline" label="Collected (30 days)" value={money(st.collected30dCents)} tone="success" />
        <PayTile icon="return-down-back-outline" label="Refunded (30 days)" value={money(st.refunded30dCents)} />
        <PayTile icon="cash-outline" label="Cash collected (30 days)" value={money(st.cash30dCents)} tone="success" />
        <PayTile icon="time-outline" label="Cash still due" value={money(st.cashDueCents)} tone={st.cashDueCents > 0 ? 'warning' : 'neutral'} />
        <PayTile
          icon="hourglass-outline"
          label="Waiting for payment"
          value={String(st.awaitingPayment)}
          tone={st.awaitingPayment > 0 ? 'warning' : 'neutral'}
          sub={st.failed > 0 ? `${st.failed} with a failed payment` : undefined}
        />
        <PayTile icon="alert-circle-outline" label="Balance due" value={String(st.balanceDue)} tone={st.balanceDue > 0 ? 'warning' : 'neutral'} />
        <PayTile icon="warning-outline" label="Disputes" value={String(st.disputes)} tone={st.disputes > 0 ? 'danger' : 'neutral'} />
      </View>

      {/* --------------------------- Recent payments --------------------------- */}
      <SectionTitle title="Recent payments" />
      {!paymentsQ.data ? (
        <AdminState loading={paymentsQ.loading} error={paymentsQ.error} onRetry={paymentsQ.refresh} />
      ) : paymentsQ.data.length === 0 ? (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <IconChip icon="receipt-outline" />
          <View style={{ flex: 1 }}>
            <T v="title">No payments yet</T>
            <T v="small" c="textSecondary">
              They show here as soon as customers pay online or in cash.
            </T>
          </View>
        </Card>
      ) : (
        <Card padded={false}>
          {paymentsQ.data.map((p, i) => (
            <PaymentListRow key={p.id} p={p} first={i === 0} />
          ))}
        </Card>
      )}
      <Gap h={spacing.xl} />
    </Screen>
  );
}
