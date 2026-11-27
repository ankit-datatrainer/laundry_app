import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React, { ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  PressableProps,
  ScrollView,
  StyleProp,
  StyleSheet,
  Switch,
  Text as RNText,
  TextInput,
  TextInputProps,
  TextProps,
  TextStyle,
  View,
  ViewProps,
  ViewStyle,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HIT, ThemeColors, TypeVariant, fonts, radius, shadow, spacing, typography, useTheme } from '@/theme';

export type IconName = keyof typeof Ionicons.glyphMap;
type ColorKey = keyof ThemeColors;

export const haptic = (kind: 'tap' | 'select' | 'success' | 'warn' = 'tap') => {
  if (Platform.OS === 'web') return;
  if (kind === 'select') Haptics.selectionAsync().catch(() => {});
  else if (kind === 'success') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  else if (kind === 'warn') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  else Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
};

/* ------------------------------- Text -------------------------------- */

export function T({
  v = 'body',
  c = 'text',
  center,
  style,
  ...rest
}: TextProps & { v?: TypeVariant; c?: ColorKey | (string & {}); center?: boolean }) {
  const { colors } = useTheme();
  const color = (colors as Record<string, string>)[c] ?? c;
  return <RNText maxFontSizeMultiplier={1.35} {...rest} style={[typography[v] as TextStyle, { color }, center && { textAlign: 'center' }, style]} />;
}

export function Icon({ name, size = 20, color = 'text' }: { name: IconName | (string & {}); size?: number; color?: ColorKey | (string & {}) }) {
  const { colors } = useTheme();
  return <Ionicons name={name as IconName} size={size} color={(colors as Record<string, string>)[color] ?? color} />;
}

/* ----------------------------- Pressables ----------------------------- */

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Tap({
  children,
  style,
  scaleTo = 0.97,
  feedback,
  onPress,
  ...rest
}: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle>; scaleTo?: number; feedback?: 'tap' | 'select' | false }) {
  const scale = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...rest}
      onPressIn={(e) => {
        scale.set(withSpring(scaleTo, { damping: 20, stiffness: 400 }));
        rest.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.set(withSpring(1, { damping: 18, stiffness: 300 }));
        rest.onPressOut?.(e);
      }}
      onPress={(e) => {
        if (feedback !== false) haptic(feedback ?? 'tap');
        onPress?.(e);
      }}
      style={[style, anim, rest.disabled ? { opacity: 0.5 } : null]}>
      {children}
    </AnimatedPressable>
  );
}

type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger' | 'ink';

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'lg',
  icon,
  iconRight,
  loading,
  disabled,
  full = true,
  right,
  style,
  accessibilityLabel,
}: {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: 'lg' | 'md' | 'sm';
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
  disabled?: boolean;
  full?: boolean;
  right?: ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const palette: Record<ButtonVariant, { bg: string; fg: string; border?: string }> = {
    primary: { bg: colors.primary, fg: colors.onPrimary },
    accent: { bg: colors.accent, fg: colors.onAccent },
    ink: { bg: colors.ink, fg: colors.onInk },
    secondary: { bg: colors.card, fg: colors.text, border: colors.borderStrong },
    ghost: { bg: 'transparent', fg: colors.primary },
    danger: { bg: colors.dangerSoft, fg: colors.danger },
  };
  const p = palette[variant];
  const h = size === 'lg' ? 56 : size === 'md' ? 48 : 40;
  return (
    <Tap
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      hitSlop={size === 'sm' ? 6 : 0}
      style={[
        {
          height: h,
          borderRadius: size === 'sm' ? radius.md : radius.lg,
          backgroundColor: p.bg,
          borderWidth: p.border ? 1 : 0,
          borderColor: p.border,
          paddingHorizontal: size === 'sm' ? spacing.md : spacing.xl,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.sm,
          alignSelf: full ? 'stretch' : 'flex-start',
        },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={p.fg} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={size === 'sm' ? 16 : 20} color={p.fg} />}
          <RNText maxFontSizeMultiplier={1.2} numberOfLines={1} style={[typography.button, { color: p.fg, fontSize: size === 'sm' ? 14 : 16 }]}>
            {label}
          </RNText>
          {iconRight && <Ionicons name={iconRight} size={size === 'sm' ? 16 : 20} color={p.fg} />}
          {right}
        </>
      )}
    </Tap>
  );
}

export function IconButton({
  name,
  onPress,
  label,
  tone = 'card',
  size = 44,
  badge,
  color,
}: {
  name: IconName;
  onPress?: () => void;
  label: string;
  tone?: 'card' | 'muted' | 'clear' | 'glass';
  size?: number;
  badge?: number;
  color?: ColorKey;
}) {
  const { colors } = useTheme();
  const bg = tone === 'card' ? colors.card : tone === 'muted' ? colors.muted : tone === 'glass' ? 'rgba(0,0,0,0.32)' : 'transparent';
  return (
    <Tap
      onPress={onPress}
      accessibilityLabel={label}
      hitSlop={Math.max(0, (HIT - size) / 2)}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: tone === 'card' ? StyleSheet.hairlineWidth : 0,
        borderColor: colors.border,
      }}>
      <Ionicons name={name} size={Math.round(size * 0.48)} color={tone === 'glass' ? '#fff' : colors[color ?? 'text']} />
      {!!badge && (
        <View style={{ position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 2, borderColor: colors.bg }}>
          <RNText allowFontScaling={false} style={{ color: '#fff', fontSize: 10, fontFamily: fonts.bold }}>{badge > 9 ? '9+' : badge}</RNText>
        </View>
      )}
    </Tap>
  );
}

/* ------------------------------ Layout ------------------------------- */

export function Screen({
  children,
  scroll = true,
  top = true,
  header,
  footer,
  padded = true,
  keyboard,
  contentStyle,
  bg,
  gradient,
}: {
  children: ReactNode;
  scroll?: boolean;
  top?: boolean;
  header?: ReactNode;
  footer?: ReactNode;
  padded?: boolean;
  keyboard?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  bg?: ColorKey;
  /** Soft sky-blue wash at the top of the screen, as in the brand reference. */
  gradient?: boolean;
}) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const pad = padded ? spacing.xl : 0;
  const body = scroll ? (
    <ScrollView
      style={{ flex: 1 }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[{ paddingHorizontal: pad, paddingBottom: footer ? spacing.xxl : insets.bottom + spacing.xxxl, paddingTop: spacing.sm }, contentStyle]}>
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1, paddingHorizontal: pad }, contentStyle]}>{children}</View>
  );
  const inner = (
    <View style={{ flex: 1, backgroundColor: colors[bg ?? 'bg'], paddingTop: top ? insets.top : 0 }}>
      {gradient && (
        <LinearGradient
          pointerEvents="none"
          colors={isDark ? ['#123247', colors.bg] : ['#C7E3F3', colors.bg]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 360 }}
        />
      )}
      {header}
      {body}
      {footer && (
        <View style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: Math.max(insets.bottom, spacing.lg), backgroundColor: colors.bgElevated, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
          {footer}
        </View>
      )}
    </View>
  );
  if (!keyboard) return inner;
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {inner}
    </KeyboardAvoidingView>
  );
}

export const goBack = (fallback: string = '/') => {
  if (router.canGoBack()) router.back();
  else router.replace(fallback as never);
};

export function Header({ title, subtitle, right, onBack, back = true, close }: { title?: string; subtitle?: string; right?: ReactNode; onBack?: () => void; back?: boolean; close?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.md, minHeight: 60 }}>
      {back && <IconButton name={close ? 'close' : 'chevron-back'} label={close ? 'Close' : 'Go back'} onPress={onBack ?? (() => goBack())} />}
      <View style={{ flex: 1 }}>
        {!!title && (
          <T v="h3" numberOfLines={1} accessibilityRole="header">
            {title}
          </T>
        )}
        {!!subtitle && (
          <T v="small" c="textSecondary" numberOfLines={1}>
            {subtitle}
          </T>
        )}
      </View>
      {right}
    </View>
  );
}

export function Card({ children, style, onPress, padded = true, accessibilityLabel }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; padded?: boolean; accessibilityLabel?: string }) {
  const { colors, isDark } = useTheme();
  const base: ViewStyle = {
    backgroundColor: colors.card,
    borderRadius: radius.xl,
    padding: padded ? spacing.lg : 0,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    ...(isDark ? {} : shadow(colors.shadow, 1)),
  };
  if (onPress)
    return (
      <Tap onPress={onPress} style={[base, style]} scaleTo={0.985} accessibilityLabel={accessibilityLabel}>
        {children}
      </Tap>
    );
  return <View style={[base, style]}>{children}</View>;
}

export const Row = ({ children, style, gap = spacing.sm, center = true, between, ...rest }: Omit<ViewProps, 'style'> & { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number; center?: boolean; between?: boolean }) => (
  <View {...rest} style={[{ flexDirection: 'row', alignItems: center ? 'center' : 'flex-start', gap, justifyContent: between ? 'space-between' : 'flex-start' }, style]}>{children}</View>
);

export const Gap = ({ h = spacing.lg }: { h?: number }) => <View style={{ height: h }} />;

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border, alignSelf: 'stretch' }, style]} />;
}

export function SectionTitle({ title, action, onAction, style }: { title: string; action?: string; onAction?: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Row between style={[{ marginTop: spacing.xxl, marginBottom: spacing.md }, style]}>
      <T v="h2" accessibilityRole="header">
        {title}
      </T>
      {action && (
        <Pressable onPress={onAction} hitSlop={12} accessibilityRole="button">
          <T v="smallBold" c="primary">
            {action}
          </T>
        </Pressable>
      )}
    </Row>
  );
}

/* ------------------------------ Controls ------------------------------ */

export function Chip({ label, selected, onPress, icon, small }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName; small?: boolean }) {
  const { colors } = useTheme();
  return (
    <Tap
      onPress={onPress}
      feedback="select"
      disabled={!onPress}
      accessibilityLabel={label}
      accessibilityState={{ selected: !!selected }}
      hitSlop={{ top: 6, bottom: 6 }}
      style={[
        {
          height: small ? 32 : 40,
          paddingHorizontal: small ? spacing.md : spacing.lg,
          borderRadius: radius.pill,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          backgroundColor: selected ? colors.ink : colors.card,
          borderWidth: 1,
          borderColor: selected ? colors.ink : colors.border,
        },
        !onPress && { opacity: 1 },
      ]}>
      {icon && <Ionicons name={icon} size={small ? 14 : 16} color={selected ? colors.onInk : colors.textSecondary} />}
      <RNText maxFontSizeMultiplier={1.2} style={[typography.smallBold, { color: selected ? colors.onInk : colors.text }]}>{label}</RNText>
    </Tap>
  );
}

type Tone = 'info' | 'success' | 'warning' | 'danger' | 'neutral' | 'primary' | 'accent';

export function Badge({ label, tone = 'neutral', icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const { colors } = useTheme();
  const map: Record<Tone, [string, string]> = {
    info: [colors.infoSoft, colors.info],
    success: [colors.successSoft, colors.success],
    warning: [colors.warningSoft, colors.warning],
    danger: [colors.dangerSoft, colors.danger],
    neutral: [colors.muted, colors.textSecondary],
    primary: [colors.primarySoft, colors.onPrimarySoft],
    accent: [colors.accent, colors.onAccent],
  };
  const [bg, fg] = map[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: bg, paddingHorizontal: 8, height: 24, borderRadius: radius.sm, alignSelf: 'flex-start' }}>
      {icon && <Ionicons name={icon} size={12} color={fg} />}
      <RNText maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.bold, fontSize: 11.5, color: fg }}>{label}</RNText>
    </View>
  );
}

export function Segmented<V extends string>({ options, value, onChange }: { options: { value: V; label: string; count?: number }[]; value: V; onChange: (v: V) => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', backgroundColor: colors.muted, borderRadius: radius.md, padding: 4 }} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => {
              haptic('select');
              onChange(o.value);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={{ flex: 1, minHeight: 40, borderRadius: radius.sm + 1, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, backgroundColor: on ? colors.card : 'transparent', ...(on ? shadow(colors.shadow, 1) : {}) }}>
            <RNText maxFontSizeMultiplier={1.2} style={[typography.smallBold, { color: on ? colors.text : colors.textSecondary }]}>{o.label}</RNText>
            {!!o.count && (
              <View style={{ minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: on ? colors.primary : colors.mutedStrong, alignItems: 'center', justifyContent: 'center' }}>
                <RNText allowFontScaling={false} style={{ fontFamily: fonts.bold, fontSize: 10.5, color: on ? colors.onPrimary : colors.textSecondary }}>{o.count}</RNText>
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field({
  label,
  error,
  hint,
  icon,
  secure,
  style,
  right,
  ...rest
}: TextInputProps & { label?: string; error?: string; hint?: string; icon?: IconName; secure?: boolean; right?: ReactNode }) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(!!secure);
  return (
    <View style={{ gap: 6 }}>
      {!!label && (
        <T v="smallBold" c="textSecondary">
          {label}
        </T>
      )}
      <View
        style={{
          flexDirection: 'row',
          alignItems: rest.multiline ? 'flex-start' : 'center',
          gap: spacing.sm,
          minHeight: 54,
          borderRadius: radius.lg,
          paddingHorizontal: spacing.lg,
          paddingVertical: rest.multiline ? spacing.md : 0,
          backgroundColor: colors.card,
          borderWidth: 1.5,
          borderColor: error ? colors.danger : focused ? colors.primary : colors.border,
        }}>
        {icon && <Ionicons name={icon} size={18} color={colors.textTertiary} />}
        <TextInput
          placeholderTextColor={colors.textTertiary}
          selectionColor={colors.primary}
          accessibilityLabel={label ?? rest.placeholder}
          maxFontSizeMultiplier={1.3}
          {...rest}
          secureTextEntry={hidden}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[
            typography.bodyMedium,
            { flex: 1, color: colors.text, paddingVertical: 0, minHeight: rest.multiline ? 84 : 50, textAlignVertical: rest.multiline ? 'top' : 'center' },
            Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
            style,
          ]}
        />
        {secure && (
          <Pressable onPress={() => setHidden((h) => !h)} hitSlop={12} accessibilityRole="button" accessibilityLabel={hidden ? 'Show password' : 'Hide password'}>
            <Ionicons name={hidden ? 'eye-outline' : 'eye-off-outline'} size={20} color={colors.textSecondary} />
          </Pressable>
        )}
        {right}
      </View>
      {!!(error || hint) && (
        <T v="caption" c={error ? 'danger' : 'textTertiary'} accessibilityLiveRegion={error ? 'polite' : 'none'}>
          {error || hint}
        </T>
      )}
    </View>
  );
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  const { colors } = useTheme();
  return (
    <Switch
      value={value}
      onValueChange={(v) => {
        haptic('select');
        onChange(v);
      }}
      accessibilityLabel={label}
      trackColor={{ false: colors.mutedStrong, true: colors.primary }}
      thumbColor={Platform.OS === 'android' ? '#FFFFFF' : undefined}
      ios_backgroundColor={colors.mutedStrong}
      {...(Platform.OS === 'web' ? ({ activeThumbColor: '#FFFFFF' } as object) : {})}
    />
  );
}

export function Stepper({ value, onChange, min = 0, max = 99, step = 1, unit, compact, trash }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string; compact?: boolean; /** Show a bin instead of minus when the next press removes the item (baskets). */ trash?: boolean }) {
  const removes = !!trash && min === 0 && value - step <= 0;
  const { colors } = useTheme();
  const size = compact ? 34 : 40;
  const btn = (dir: -1 | 1) => {
    const next = Math.min(max, Math.max(min, value + dir * step));
    const disabled = next === value;
    return (
      <Tap
        onPress={() => onChange(next)}
        feedback="select"
        disabled={disabled}
        hitSlop={(HIT - size) / 2}
        accessibilityLabel={dir === 1 ? 'Increase' : removes ? 'Remove' : 'Decrease'}
        style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: dir === 1 ? colors.primary : colors.muted }}>
        <Ionicons name={dir === 1 ? 'add' : removes ? 'trash-outline' : 'remove'} size={dir === 1 ? 20 : 17} color={dir === 1 ? colors.onPrimary : colors.text} />
      </Tap>
    );
  };
  return (
    <Row gap={spacing.sm}>
      {btn(-1)}
      <RNText maxFontSizeMultiplier={1.2} accessibilityLiveRegion="polite" style={[typography.bodyBold, { color: colors.text, minWidth: unit ? 48 : 26, textAlign: 'center' }]}>
        {value}
        {unit ? ` ${unit}` : ''}
      </RNText>
      {btn(1)}
    </Row>
  );
}

export function Stars({ rating, size = 14, onChange }: { rating: number; size?: number; onChange?: (n: number) => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: onChange ? 8 : 2 }} accessibilityLabel={`${rating} out of 5 stars`} accessibilityRole={onChange ? 'adjustable' : 'text'}>
      {[1, 2, 3, 4, 5].map((n) => {
        const name: IconName = rating >= n ? 'star' : rating >= n - 0.5 ? 'star-half' : 'star-outline';
        const star = <Ionicons key={n} name={name} size={size} color={rating >= n - 0.5 ? colors.star : colors.borderStrong} />;
        return onChange ? (
          <Tap key={n} onPress={() => onChange(n)} feedback="select" accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`} hitSlop={4}>
            {star}
          </Tap>
        ) : (
          star
        );
      })}
    </View>
  );
}

export function RatingInline({ rating, count, size = 13 }: { rating: number; count?: number; size?: number }) {
  const { colors } = useTheme();
  return (
    <Row gap={4} style={{ flexShrink: 0 }}>
      <Ionicons name="star" size={size} color={colors.star} />
      <RNText maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.bold, fontSize: size, color: colors.text }}>{rating ? rating.toFixed(1) : 'New'}</RNText>
      {count !== undefined && count > 0 && (
        <RNText maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.medium, fontSize: size, color: colors.textTertiary }}>({count > 999 ? `${(count / 1000).toFixed(1)}k` : count})</RNText>
      )}
    </Row>
  );
}

export function ListRow({
  icon,
  title,
  subtitle,
  right,
  onPress,
  danger,
  chevron = true,
  iconTone,
}: {
  icon?: IconName;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  onPress?: () => void;
  danger?: boolean;
  chevron?: boolean;
  iconTone?: ColorKey;
}) {
  const { colors } = useTheme();
  const content = (
    <Row gap={spacing.md} style={{ minHeight: 60, paddingVertical: spacing.sm }}>
      {icon && (
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: danger ? colors.dangerSoft : colors.muted, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={19} color={danger ? colors.danger : colors[iconTone ?? 'text']} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <T v="title" c={danger ? 'danger' : 'text'}>
          {title}
        </T>
        {!!subtitle && (
          <T v="small" c="textSecondary" numberOfLines={2}>
            {subtitle}
          </T>
        )}
      </View>
      {right}
      {onPress && chevron && !right && <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />}
    </Row>
  );
  if (!onPress) return content;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={title} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
      {content}
    </Pressable>
  );
}

export function EmptyState({ icon, title, body, action, onAction }: { icon: IconName; title: string; body: string; action?: string; onAction?: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: spacing.huge, paddingHorizontal: spacing.xl, gap: spacing.md }}>
      <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={38} color={colors.onPrimarySoft} />
      </View>
      <T v="h2" center>
        {title}
      </T>
      <T c="textSecondary" center>
        {body}
      </T>
      {action && <Button label={action} onPress={onAction} full={false} size="md" style={{ marginTop: spacing.sm, alignSelf: 'center' }} />}
    </View>
  );
}

export function Notice({ icon = 'information-circle-outline', text, tone = 'info', title }: { icon?: IconName; text: string; tone?: Tone; title?: string }) {
  const { colors } = useTheme();
  const map: Record<Tone, [string, string]> = {
    info: [colors.infoSoft, colors.info],
    success: [colors.successSoft, colors.success],
    warning: [colors.warningSoft, colors.warning],
    danger: [colors.dangerSoft, colors.danger],
    neutral: [colors.muted, colors.textSecondary],
    primary: [colors.primarySoft, colors.onPrimarySoft],
    accent: [colors.accent, colors.onAccent],
  };
  const [bg, fg] = map[tone];
  return (
    <View style={{ flexDirection: 'row', gap: spacing.md, backgroundColor: bg, borderRadius: radius.lg, padding: spacing.md + 2 }}>
      <Ionicons name={icon} size={20} color={fg} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, gap: 2 }}>
        {!!title && <T v="smallBold">{title}</T>}
        <T v="small" c="text">
          {text}
        </T>
      </View>
    </View>
  );
}

export function Avatar({ name, size = 44, tone = 'primary' }: { name: string; size?: number; tone?: 'primary' | 'ink' | 'accent' }) {
  const { colors } = useTheme();
  const bg = tone === 'primary' ? colors.primarySoft : tone === 'accent' ? colors.accent : colors.ink;
  const fg = tone === 'primary' ? colors.onPrimarySoft : tone === 'accent' ? colors.onAccent : colors.onInk;
  const ini = name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }} accessible={false}>
      <RNText allowFontScaling={false} style={{ fontFamily: fonts.bold, fontSize: size * 0.36, color: fg }}>{ini}</RNText>
    </View>
  );
}

export function PriceRow({ label, value, bold, tone, hint }: { label: string; value: string; bold?: boolean; tone?: ColorKey; hint?: string }) {
  return (
    <Row between style={{ paddingVertical: 5 }} center={false}>
      <View style={{ flex: 1, paddingRight: spacing.md }}>
        <T v={bold ? 'h3' : 'body'} c={bold ? 'text' : 'textSecondary'}>
          {label}
        </T>
        {!!hint && (
          <T v="caption" c="textTertiary">
            {hint}
          </T>
        )}
      </View>
      <T v={bold ? 'h3' : 'bodyMedium'} c={tone ?? 'text'}>
        {value}
      </T>
    </Row>
  );
}

export function Radio({ selected }: { selected: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: selected ? colors.primary : colors.borderStrong, alignItems: 'center', justifyContent: 'center' }}>
      {selected && <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: colors.primary }} />}
    </View>
  );
}

export function OptionCard({ title, subtitle, selected, onPress, right, icon }: { title: string; subtitle?: string; selected: boolean; onPress: () => void; right?: ReactNode; icon?: IconName }) {
  const { colors } = useTheme();
  return (
    <Tap
      onPress={onPress}
      feedback="select"
      scaleTo={0.985}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: 1.5, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primarySoft : colors.card }}>
      {icon && <Ionicons name={icon} size={22} color={selected ? colors.onPrimarySoft : colors.textSecondary} />}
      <View style={{ flex: 1 }}>
        <T v="title">{title}</T>
        {!!subtitle && (
          <T v="small" c="textSecondary">
            {subtitle}
          </T>
        )}
      </View>
      {right ?? <Radio selected={selected} />}
    </Tap>
  );
}
