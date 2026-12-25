import { Link, router, useLocalSearchParams, type Href } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { AuthTitle } from '@/components/AuthTitle';
import { Checkbox, LegalConsent } from '@/components/forms';
import { Button, Field, Gap, IconButton, Notice, Row, Screen, T } from '@/components/ui';
import { Brand } from '@/config/brand';
import { digits, formatPhone, isValidEmail } from '@/lib/format';
import { cloudEnabled } from '@/lib/supabase';
import { useApp } from '@/store';
import { spacing } from '@/theme';

export default function SignUp() {
  const { drive } = useLocalSearchParams<{ drive?: string }>();
  const signUp = useApp((s) => s.signUp);
  const setNotifPrefs = useApp((s) => s.setNotifPrefs);
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '', referralCode: '' });
  const [agree, setAgree] = useState(false);
  const [sms, setSms] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => {
    setF((p) => ({ ...p, [k]: k === 'phone' ? formatPhone(v) : k === 'referralCode' ? v.toUpperCase() : v }));
    setErrors((e) => ({ ...e, [k]: '', form: '' }));
  };

  const submit = async () => {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 2) e.name = 'Enter your name.';
    if (!isValidEmail(f.email)) e.email = 'Enter a valid email address.';
    if (f.phone && digits(f.phone).length !== 10) e.phone = 'Enter a 10-digit US mobile number, or leave it blank.';
    if (f.password.length < 8) e.password = 'Use at least 8 characters.';
    if (!agree) e.form = 'Please accept the Terms of Service and Privacy Policy to continue.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const res = await signUp(f);
    setBusy(false);
    if (!res.ok) {
      if (res.error === 'REFERRAL') return setErrors({ referralCode: 'We could not find that invite code. Check it or leave it blank.' });
      if (/already exists/i.test(res.error)) return setErrors({ email: res.error });
      return setErrors({ form: res.error });
    }
    if (sms) setNotifPrefs({ ...res.data.notifPrefs, sms: true });
    if (router.canDismiss()) router.dismissAll();
    router.replace(drive === '1' ? '/driver' as Href : '/home');
  };

  return (
    <Screen
      keyboard
      gradient
      header={
        <View style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
          <IconButton name="chevron-back" label="Go back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))} />
        </View>
      }>
      <AuthTitle lead="Create" title="your account" body="Just your name, email and a password. No verification code, you are in straight away." />
      <Gap h={spacing.xxl} />
      <View style={{ gap: spacing.lg }}>
        <Field label="Full name" icon="person-outline" value={f.name} onChangeText={set('name')} placeholder="Alex Morgan" autoComplete="name" textContentType="name" autoCapitalize="words" error={errors.name} returnKeyType="next" />
        <Field label="Email" icon="mail-outline" value={f.email} onChangeText={set('email')} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" error={errors.email} returnKeyType="next" />
        <Field label="Password" icon="lock-closed-outline" value={f.password} onChangeText={set('password')} placeholder="At least 8 characters" secure autoComplete="new-password" textContentType="newPassword" error={errors.password} />
        <Field
          label="Mobile number (optional)"
          icon="call-outline"
          value={f.phone}
          onChangeText={set('phone')}
          placeholder="(555) 555-0100"
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          error={errors.phone}
          hint="Lets your driver reach you about a pickup. You can add it later."
        />
        {showInvite ? (
          <Field label="Invite code" icon="gift-outline" value={f.referralCode} onChangeText={set('referralCode')} placeholder="e.g. ALEX-FRESH" autoCapitalize="characters" autoCorrect={false} error={errors.referralCode} hint="You and your friend both get $10 in credit." />
        ) : (
          <Button label="Have an invite code?" variant="ghost" size="sm" icon="gift-outline" full={false} onPress={() => setShowInvite(true)} />
        )}
        <Checkbox checked={agree} onChange={(v) => (setAgree(v), setErrors((e) => ({ ...e, form: '' })))} label="I am 18 or older and agree to the Terms of Service and Privacy Policy">
          <LegalConsent />
        </Checkbox>
        <Checkbox checked={sms} onChange={setSms} label="Send me offers by text message. Optional.">
          <T v="small" c="textSecondary">
            Optional: text me offers and reminders from {Brand.name}. Message and data rates may apply. Reply STOP to opt out. Consent is not a condition of purchase.
          </T>
        </Checkbox>
        {!!errors.form && <Notice tone="danger" icon="alert-circle-outline" text={errors.form} />}
        <Button label="Create account" variant="ink" onPress={submit} loading={busy} />
        {!cloudEnabled && (
          <T v="caption" c="textTertiary" center>
            Offline demo mode: this account is saved on this device only.
          </T>
        )}
      </View>
      <Row style={{ justifyContent: 'center', marginTop: spacing.xxl }} gap={4}>
        <T v="small" c="textSecondary">
          Already have an account?
        </T>
        <Link href={drive === '1' ? '/sign-in?drive=1' as Href : '/sign-in'} replace>
          <T v="smallBold" c="text" style={{ textDecorationLine: 'underline' }}>
            Log in
          </T>
        </Link>
      </Row>
    </Screen>
  );
}
