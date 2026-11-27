import { Ionicons } from '@expo/vector-icons';
import { Link } from 'expo-router';
import React from 'react';
import { Pressable, View } from 'react-native';

import { spacing, useTheme } from '@/theme';

import { T } from './ui';

export function Checkbox({ checked, onChange, children, label }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode; label: string }) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={() => onChange(!checked)} accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={label} hitSlop={8} style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start', minHeight: 44 }}>
      <View style={{ width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: checked ? colors.primary : colors.borderStrong, backgroundColor: checked ? colors.primary : 'transparent', alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
        {checked && <Ionicons name="checkmark" size={16} color={colors.onPrimary} />}
      </View>
      <View style={{ flex: 1 }}>{children}</View>
    </Pressable>
  );
}

export function LegalConsent() {
  return (
    <T v="small" c="textSecondary">
      I am 18 or older and agree to the{' '}
      <Link href={{ pathname: '/legal/[doc]', params: { doc: 'terms' } }}>
        <T v="smallBold" c="primary">
          Terms of Service
        </T>
      </Link>{' '}
      and{' '}
      <Link href={{ pathname: '/legal/[doc]', params: { doc: 'privacy' } }}>
        <T v="smallBold" c="primary">
          Privacy Policy
        </T>
      </Link>
      .
    </T>
  );
}
