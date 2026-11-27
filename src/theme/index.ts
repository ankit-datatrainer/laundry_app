import { useColorScheme } from 'react-native';

import { useApp } from '@/store';

import { darkColors, lightColors } from './tokens';

export * from './tokens';

export function useTheme() {
  const pref = useApp((s) => s.themePref);
  const system = useColorScheme();
  const scheme: 'light' | 'dark' = pref === 'system' ? (system === 'dark' ? 'dark' : 'light') : pref;
  const isDark = scheme === 'dark';
  return { colors: isDark ? darkColors : lightColors, scheme, isDark };
}
