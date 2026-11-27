import { Fraunces_500Medium_Italic } from '@expo-google-fonts/fraunces/500Medium_Italic';
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';
import { PlusJakartaSans_400Regular } from '@expo-google-fonts/plus-jakarta-sans/400Regular';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DialogHost, ToastHost, toast } from '@/components/overlays';
import { onCloudError } from '@/lib/cloud';
import { useApp } from '@/store';
import { useTheme } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const { colors, isDark } = useTheme();
  const hydrated = useApp((s) => s._hydrated);
  const sessionReady = useApp((s) => s._ready);
  const bootstrap = useApp((s) => s.bootstrap);
  const signedIn = useApp((s) => !!s.currentUserId);
  const tick = useApp((s) => s.tick);
  const [fontsLoaded, fontError] = useFonts({
    Fraunces_600SemiBold,
    Fraunces_500Medium_Italic,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });
  const ready = hydrated && sessionReady && (fontsLoaded || !!fontError);

  // Restore the signed-in session (Supabase) once saved settings are loaded.
  useEffect(() => {
    if (hydrated) void bootstrap();
  }, [hydrated, bootstrap]);

  // Background save failures (for example lost connection) are shown to the user.
  useEffect(() => onCloudError((msg) => toast(msg, 'error')), []);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.bg).catch(() => {});
  }, [colors.bg]);

  // Demo engine: moves simulated orders through their stages while the app is open.
  useEffect(() => {
    if (!ready || !signedIn) return;
    tick();
    const t = setInterval(tick, 4000);
    return () => clearInterval(t);
  }, [ready, signedIn, tick]);

  if (!ready) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;

  const nav = isDark ? DarkTheme : DefaultTheme;
  const theme = { ...nav, colors: { ...nav.colors, background: colors.bg, card: colors.bg, text: colors.text, border: colors.border, primary: colors.primary } };

  return (
    <SafeAreaProvider>
      <ThemeProvider value={theme}>
        <View style={{ flex: 1, backgroundColor: isDark ? '#05080A' : '#D9E5EC' }}>
          <View style={[{ flex: 1, backgroundColor: colors.bg }, Platform.OS === 'web' ? { width: '100%', maxWidth: 480, alignSelf: 'center', overflow: 'hidden' } : null]}>
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />
            <ToastHost />
          </View>
        </View>
        <DialogHost />
        <StatusBar style={isDark ? 'light' : 'dark'} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
