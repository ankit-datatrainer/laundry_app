import { Platform, TextStyle } from 'react-native';

export type ThemeColors = {
  bg: string;
  bgElevated: string;
  card: string;
  muted: string;
  mutedStrong: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  primary: string;
  primaryPressed: string;
  onPrimary: string;
  primarySoft: string;
  onPrimarySoft: string;
  accent: string;
  onAccent: string;
  ink: string;
  onInk: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;
  star: string;
  overlay: string;
  shadow: string;
  tabBar: string;
  /** Decorative highlight colours from the brand palette (icon badges, illustrations). */
  sky: string;
  orange: string;
  onBadge: string;
};

export const lightColors: ThemeColors = {
  bg: '#EAF1F5',
  bgElevated: '#F6FAFC',
  card: '#FFFFFF',
  muted: '#E2EBF0',
  mutedStrong: '#D2DEE5',
  border: '#DAE4EA',
  borderStrong: '#BCCBD4',
  text: '#0E1215',
  textSecondary: '#4A565D',
  textTertiary: '#56636B',
  primary: '#111416',
  primaryPressed: '#000000',
  onPrimary: '#FFFFFF',
  primarySoft: '#CDE8F7',
  onPrimarySoft: '#0B3A55',
  accent: '#B5DFF5',
  onAccent: '#082C42',
  ink: '#111416',
  onInk: '#FFFFFF',
  success: '#136B44',
  successSoft: '#D9F1E5',
  warning: '#8F4B00',
  warningSoft: '#FFE9CC',
  danger: '#B02A2A',
  dangerSoft: '#FBE1E1',
  info: '#1F5F8B',
  infoSoft: '#DCEEF9',
  star: '#E39B0B',
  overlay: 'rgba(12,20,26,0.45)',
  shadow: '#5B7A8C',
  tabBar: 'rgba(255,255,255,0.96)',
  sky: '#5AB4E5',
  orange: '#F5A524',
  onBadge: '#FFFFFF',
};

export const darkColors: ThemeColors = {
  bg: '#0B1014',
  bgElevated: '#131A1F',
  card: '#151D23',
  muted: '#1C262D',
  mutedStrong: '#27333B',
  border: '#222D35',
  borderStrong: '#36444D',
  text: '#EEF4F7',
  textSecondary: '#A8B5BC',
  textTertiary: '#8D9AA2',
  primary: '#F1F6F9',
  primaryPressed: '#D8E2E8',
  onPrimary: '#0B1014',
  primarySoft: '#16303F',
  onPrimarySoft: '#A6DAF4',
  accent: '#86CBEE',
  onAccent: '#052234',
  ink: '#F1F6F9',
  onInk: '#0B1014',
  success: '#55C893',
  successSoft: '#11301F',
  warning: '#F5B04C',
  warningSoft: '#352611',
  danger: '#F27A7A',
  dangerSoft: '#3A1818',
  info: '#86BFEA',
  infoSoft: '#132A3B',
  star: '#F5C542',
  overlay: 'rgba(0,0,0,0.62)',
  shadow: '#000000',
  tabBar: 'rgba(24,32,38,0.97)',
  sky: '#5AB4E5',
  orange: '#F5A524',
  onBadge: '#FFFFFF',
};

export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 20, xxl: 28, pill: 999 } as const;

export const fonts = {
  display: 'PlusJakartaSans_500Medium',
  displayStrong: 'PlusJakartaSans_600SemiBold',
  /** Serif italic used sparingly for emphasis, like the reference's "Total time". */
  displayItalic: 'Fraunces_500Medium_Italic',
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  extrabold: 'PlusJakartaSans_800ExtraBold',
} as const;

export const typography = {
  hero: { fontFamily: fonts.display, fontSize: 38, lineHeight: 44, letterSpacing: -1.2 },
  display: { fontFamily: fonts.display, fontSize: 30, lineHeight: 36, letterSpacing: -0.9 },
  h1: { fontFamily: fonts.displayStrong, fontSize: 24, lineHeight: 30, letterSpacing: -0.5 },
  h2: { fontFamily: fonts.bold, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  h3: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 23, letterSpacing: -0.2 },
  title: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, letterSpacing: -0.1 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  bodyMedium: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 22 },
  bodyBold: { fontFamily: fonts.bold, fontSize: 15, lineHeight: 22 },
  small: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  smallMedium: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  smallBold: { fontFamily: fonts.bold, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
  overline: { fontFamily: fonts.bold, fontSize: 11, lineHeight: 14, letterSpacing: 1.1, textTransform: 'uppercase' },
  button: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 20, letterSpacing: -0.1 },
  price: { fontFamily: fonts.extrabold, fontSize: 15, lineHeight: 20 },
} satisfies Record<string, TextStyle>;

export type TypeVariant = keyof typeof typography;

export function shadow(color: string, level: 1 | 2 | 3 = 1) {
  const cfg = { 1: { y: 2, blur: 8, o: 0.06, e: 2 }, 2: { y: 8, blur: 20, o: 0.1, e: 6 }, 3: { y: 16, blur: 36, o: 0.16, e: 12 } }[level];
  return Platform.select({
    android: { elevation: cfg.e, shadowColor: color },
    default: {
      shadowColor: color,
      shadowOffset: { width: 0, height: cfg.y },
      shadowOpacity: cfg.o,
      shadowRadius: cfg.blur,
    },
  })!;
}

/** Minimum touch target (Apple HIG 44pt / Material 48dp). */
export const HIT = 48;
