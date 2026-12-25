import { Link, router, useLocalSearchParams, type Href } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { AuthTitle } from '@/components/AuthTitle';
import { confirm } from '@/components/overlays';
import { Button, Card, Divider, Field, Gap, Icon, IconButton, Notice, Row, Screen, T, Tap } from '@/components/ui';
import { Brand } from '@/config/brand';
import { isValidEmail } from '@/lib/format';
import { cloudEnabled } from '@/lib/supabase';
import { useApp } from '@/store';
import { spacing, useTheme } from '@/theme';

export default function SignIn() {
  const { colors } = useTheme();
  const signIn = useApp((s) => s.signIn);
  const signInDemo = useApp((s) => s.signInDemo);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const { drive } = useLocalSearchParams<{ drive?: string }>();
  const land = (role: 'customer' | 'partner' | 'admin') => {
    if (router.canDismiss()) router.dismissAll();
    router.replace(role === 'partner' ? '/dashboard' : role === 'admin' ? '/admin' : '/home');
  };

  const submit = async () => {
    if (!isValidEmail(email)) return setError('Enter a valid email address.');
    if (!password) return setError('Enter your password.');
    setBusy(true);
    const res = await signIn(email, password);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    if (res.data.role === 'customer' && (res.data.driverAccount || drive === '1')) {
      if (router.canDismiss()) router.dismissAll();
      return router.replace('/driver' as Href);
    }
    land(res.data.role);
  };

  const demo = (role: 'customer' | 'partner') => {
    if (signInDemo(role)) land(role);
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
      <AuthTitle lead="Welcome" title="back to your laundry" body="Log in to book a pickup, track an order or run your laundry." />
      <Gap h={spacing.xxl} />
      <View style={{ gap: spacing.lg }}>
        <Field label="Email" icon="mail-outline" value={email} onChangeText={(t) => (setEmail(t), setError(''))} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" returnKeyType="next" />
        <Field label="Password" icon="lock-closed-outline" value={password} onChangeText={(t) => (setPassword(t), setError(''))} placeholder="Your password" secure autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={submit} />
        {!!error && <Notice tone="danger" icon="alert-circle-outline" text={error} />}
        <Tap
          feedback={false}
          onPress={() =>
            confirm({
              title: 'Reset your password',
              message: `Email ${Brand.supportEmail} from the address on your account and we will send you a secure reset link.`,
              confirmLabel: 'Got it',
              cancelLabel: null,
              icon: 'key-outline',
            })
          }
          hitSlop={10}
          accessibilityLabel="Forgot password?"
          style={{ alignSelf: 'flex-end' }}>
          <T v="smallBold" c="text" style={{ textDecorationLine: 'underline' }}>
            Forgot password?
          </T>
        </Tap>
        <Button label="Log in" variant="ink" onPress={submit} loading={busy} />
      </View>

      {!cloudEnabled && (
        <>
          <Row style={{ marginVertical: spacing.xxl }} gap={spacing.md}>
            <Divider style={{ flex: 1 }} />
            <T v="caption" c="textTertiary">
              OR EXPLORE THE DEMO
            </T>
            <Divider style={{ flex: 1 }} />
          </Row>
          <View style={{ gap: spacing.md }}>
            {(
              [
                ['customer', 'Customer demo', 'Browse laundries, book a pickup and track a live order.', 'person-outline', 'sky'],
                ['partner', 'Laundry partner demo', 'Run Fold & Feather: accept orders, weigh loads, see earnings.', 'storefront-outline', 'orange'],
              ] as const
            ).map(([role, title, body, icon, tone]) => (
              <Card key={role} onPress={() => demo(role)} accessibilityLabel={`${title}. ${body}`}>
                <Row gap={spacing.md}>
                  <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: colors[tone], alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={icon} size={22} color="onBadge" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <T v="title">{title}</T>
                    <T v="small" c="textSecondary">
                      {body}
                    </T>
                  </View>
                  <Icon name="arrow-forward" size={18} color="textTertiary" />
                </Row>
              </Card>
            ))}
          </View>
        </>
      )}

      <Row style={{ justifyContent: 'center', marginTop: spacing.xxl }} gap={4}>
        <T v="small" c="textSecondary">
          New to {Brand.name}?
        </T>
        <Link href="/sign-up" replace>
          <T v="smallBold" c="text" style={{ textDecorationLine: 'underline' }}>
            Create an account
          </T>
        </Link>
      </Row>
    </Screen>
  );
}
