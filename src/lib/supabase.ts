import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

/**
 * Supabase connection. Fill these in .env (see .env.example and SUPABASE_SETUP.md).
 * Expo only inlines EXPO_PUBLIC_* variables, and only when referenced literally like this.
 */
const url = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim();
const key = (process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '').trim();

/** True when .env has real Supabase credentials. Otherwise the app runs in offline demo mode. */
export const cloudEnabled = /^https:\/\/.+/.test(url) && key.length > 20;

export const supabase: SupabaseClient | null = cloudEnabled
  ? createClient(url, key, {
      auth: {
        ...(Platform.OS !== 'web' ? { storage: AsyncStorage } : {}),
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

// Keep the session fresh only while the app is in the foreground (Supabase recommendation for React Native).
if (supabase && Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
