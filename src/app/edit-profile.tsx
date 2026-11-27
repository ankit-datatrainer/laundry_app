import React, { useState } from 'react';
import { View } from 'react-native';

import { toast } from '@/components/overlays';
import { Avatar, Button, Card, Field, Header, Row, Screen, T, goBack } from '@/components/ui';
import { Brand } from '@/config/brand';
import { digits, formatPhone } from '@/lib/format';
import { useApp, useCurrentUser } from '@/store';
import { spacing } from '@/theme';

export default function EditProfile() {
  const user = useCurrentUser();
  const updateProfile = useApp((s) => s.updateProfile);
  const changePassword = useApp((s) => s.changePassword);

  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [pw, setPw] = useState({ current: '', next: '', again: '' });
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [pwBusy, setPwBusy] = useState(false);

  if (!user) return null;

  const dirty = name.trim() !== user.name || phone !== user.phone;

  const save = () => {
    const e: Record<string, string> = {};
    if (name.trim().length < 2) e.name = 'Enter your full name.';
    if (digits(phone).length !== 10) e.phone = 'Enter a 10-digit US mobile number.';
    setErrors(e);
    if (Object.keys(e).length) return;
    const res = updateProfile({ name, phone });
    if (!res.ok) return toast(res.error, 'error');
    toast('Profile updated');
    goBack('/account');
  };

  const setPwField = (k: keyof typeof pw) => (v: string) => {
    setPw((p) => ({ ...p, [k]: v }));
    setPwErrors((e) => ({ ...e, [k]: '' }));
  };

  const savePassword = async () => {
    const e: Record<string, string> = {};
    if (!pw.current) e.current = 'Enter your current password.';
    if (pw.next.length < 8) e.next = 'Use at least 8 characters.';
    else if (pw.next === pw.current) e.next = 'Your new password must be different from the current one.';
    if (pw.again !== pw.next) e.again = 'The two passwords do not match.';
    setPwErrors(e);
    if (Object.keys(e).length) return;
    setPwBusy(true);
    const res = await changePassword(pw.current, pw.next);
    setPwBusy(false);
    if (!res.ok) return setPwErrors({ current: res.error });
    setPw({ current: '', next: '', again: '' });
    toast('Password updated');
  };

  return (
    <Screen keyboard header={<Header title="Edit profile" />} footer={<Button label="Save changes" onPress={save} disabled={!dirty} />}>
      <Row gap={spacing.lg} style={{ marginTop: spacing.sm, marginBottom: spacing.xl }}>
        <Avatar name={name || user.name} size={68} />
        <View style={{ flex: 1 }}>
          <T v="h2" numberOfLines={1}>
            {name || user.name}
          </T>
          <T v="small" c="textSecondary">
            {user.role === 'partner' ? 'Laundry partner' : 'Customer'} account
          </T>
        </View>
      </Row>

      <View style={{ gap: spacing.lg }}>
        <Field label="Full name" icon="person-outline" value={name} onChangeText={(t) => (setName(t), setErrors((e) => ({ ...e, name: '' })))} autoCapitalize="words" autoComplete="name" textContentType="name" error={errors.name} />
        <Field
          label="Mobile number"
          icon="call-outline"
          value={phone}
          onChangeText={(t) => (setPhone(formatPhone(t)), setErrors((e) => ({ ...e, phone: '' })))}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          placeholder="(555) 555-0100"
          error={errors.phone}
          hint="Shared with your driver only for an active pickup or delivery."
        />
        <Field
          label="Email"
          icon="mail-outline"
          value={user.email}
          editable={false}
          selectTextOnFocus={false}
          accessibilityLabel={`Email, ${user.email}, read only`}
          hint={`Your email is your sign-in. To change it, write to ${Brand.supportEmail} so we can verify it is you.`}
        />
      </View>

      <T v="h2" accessibilityRole="header" style={{ marginTop: spacing.xxxl, marginBottom: spacing.md }}>
        Change password
      </T>
      <Card style={{ gap: spacing.lg }}>
        <Field label="Current password" icon="lock-closed-outline" value={pw.current} onChangeText={setPwField('current')} secure autoComplete="current-password" textContentType="password" error={pwErrors.current} />
        <Field label="New password" icon="key-outline" value={pw.next} onChangeText={setPwField('next')} secure autoComplete="new-password" textContentType="newPassword" placeholder="At least 8 characters" error={pwErrors.next} />
        <Field label="Confirm new password" icon="key-outline" value={pw.again} onChangeText={setPwField('again')} secure autoComplete="new-password" textContentType="newPassword" error={pwErrors.again} onSubmitEditing={savePassword} returnKeyType="done" />
        <Button label="Update password" variant="secondary" size="md" onPress={savePassword} loading={pwBusy} disabled={!pw.current && !pw.next && !pw.again} />
      </Card>
    </Screen>
  );
}
