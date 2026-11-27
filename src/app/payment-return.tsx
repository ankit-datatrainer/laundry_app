import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';

import { Button, Screen, T } from '@/components/ui';
import { syncPayment } from '@/lib/payments';
import { useApp } from '@/store';
import { spacing, useTheme } from '@/theme';

/** Only the app's own links (or Expo Go in development) may be opened from here. */
const appLink = (v: unknown) => (typeof v === 'string' && v.length < 400 && /^(crisply|exp|exps):\/\/\S*$/i.test(v) ? v : '');

/**
 * Stripe sends customers here after the payment page (success or cancel).
 * - Web: confirm the payment with the server, then open the order.
 * - Started in the phone app: hand the customer back to the app, which closes its in-app browser.
 */
export default function PaymentReturn() {
  const { colors } = useTheme();
  const { order, status, app } = useLocalSearchParams<{ order?: string; status?: string; app?: string }>();
  const ready = useApp((s) => s._ready);
  const userId = useApp((s) => s.currentUserId);
  const sync = useApp((s) => s.sync);
  const target = appLink(app);
  const backToApp = target ? `${target}${target.includes('?') ? '&' : '?'}order=${encodeURIComponent(order ?? '')}&status=${encodeURIComponent(status ?? '')}` : '';
  const bounce = Platform.OS === 'web' && !!backToApp;
  const paid = status === 'success';

  useEffect(() => {
    if (bounce) {
      window.location.replace(backToApp);
      return;
    }
    if (!ready) return;
    let cancelled = false;
    (async () => {
      if (order && userId) {
        await syncPayment(order).catch(() => undefined);
        await sync();
      }
      if (cancelled) return;
      if (order && userId) router.replace({ pathname: '/order/[id]', params: paid ? { id: order, placed: '1' } : { id: order } });
      else router.replace('/');
    })();
    return () => {
      cancelled = true;
    };
  }, [bounce, backToApp, ready, userId, order, paid, sync]);

  return (
    <Screen>
      <View style={{ flex: 1, minHeight: 420, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing.xl }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: paid ? colors.successSoft : colors.muted, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={paid ? 'checkmark' : 'card-outline'} size={34} color={paid ? colors.success : colors.textSecondary} />
        </View>
        <T v="h2" center accessibilityRole="header" accessibilityLiveRegion="polite">
          {paid ? 'Payment received' : 'Payment not finished'}
        </T>
        <T c="textSecondary" center>
          {bounce ? 'Taking you back to the Crisply app…' : paid ? 'Confirming with the laundry and opening your order…' : 'Your order is saved. You can pay from the order page.'}
        </T>
        {bounce ? (
          <Button label="Open the Crisply app" icon="open-outline" full={false} onPress={() => Linking.openURL(backToApp)} />
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </View>
    </Screen>
  );
}
