import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { radius, shadow, spacing, useTheme } from '@/theme';

import { IconName, T } from './ui';

/** Gentle up-and-down float used by the onboarding art. */
export function Float({ children, distance = 8, duration = 2600, delay = 0 }: { children: React.ReactNode; distance?: number; duration?: number; delay?: number }) {
  const y = useSharedValue(0);
  useEffect(() => {
    const t = setTimeout(() => y.set(withRepeat(withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }), -1, true)), delay);
    return () => clearTimeout(t);
  }, [y, duration, delay]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: -distance * y.get() }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** A hand-drawn style ellipse that circles a highlighted word, as in the reference headline. */
export function Scribble({ width, height, color }: { width: number; height: number; color: string }) {
  if (!width || !height) return null;
  const w = width + 28;
  const h = height + 16;
  return (
    <Svg width={w} height={h} style={{ position: 'absolute', left: -14, top: -8 }} pointerEvents="none">
      <Path
        d={`M ${w * 0.12} ${h * 0.2} C ${w * 0.4} ${-h * 0.08}, ${w * 1.02} ${h * 0.02}, ${w * 0.985} ${h * 0.5} C ${w * 0.96} ${h * 0.98}, ${w * 0.18} ${h * 1.02}, ${w * 0.025} ${h * 0.62} C ${-w * 0.02} ${h * 0.34}, ${w * 0.22} ${h * 0.1}, ${w * 0.46} ${h * 0.08}`}
        stroke={color}
        strokeWidth={2}
        fill="none"
        strokeLinecap="round"
      />
    </Svg>
  );
}

/* ------------------------- photo + floating info card ------------------------ */

/**
 * A product photo (transparent PNG) with one small app-style card floating over its corner,
 * used on the onboarding feature slides.
 */
export function PhotoArt({
  source,
  size,
  label,
  card,
}: {
  source: number;
  size: number;
  label: string;
  card: { icon: IconName; tone: 'sky' | 'orange'; title: string; sub: string };
}) {
  const { colors, isDark } = useTheme();
  return (
    <View style={{ width: size, height: size + 24 }}>
      <Float distance={8} duration={3000}>
        <Image source={source} style={{ width: size, height: size }} contentFit="contain" accessibilityLabel={label} />
      </Float>
      <Float distance={5} duration={2400} delay={500}>
        <View
          style={{
            position: 'absolute',
            right: -8,
            top: -size * 0.32,
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            backgroundColor: colors.card,
            borderRadius: radius.lg,
            paddingVertical: spacing.sm + 2,
            paddingHorizontal: spacing.md,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.border,
            ...(isDark ? {} : shadow(colors.shadow, 2)),
          }}>
          <IconBadge name={card.icon} tone={card.tone} />
          <View>
            <T v="smallBold">{card.title}</T>
            <T v="caption" c="textSecondary">
              {card.sub}
            </T>
          </View>
        </View>
      </Float>
    </View>
  );
}

/* ---------------------------- feature mock-ups --------------------------- */

const IconBadge = ({ name, tone }: { name: IconName; tone: 'sky' | 'orange' }) => {
  const { colors } = useTheme();
  return (
    <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: colors[tone], alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={name} size={18} color={colors.onBadge} />
    </View>
  );
};

/** Circular progress ring with a centred label, as on the reference home card. */
export function ProgressRing({ pct, size = 64, label, sub }: { pct: number; size?: number; label: string; sub?: string }) {
  const { colors } = useTheme();
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessible accessibilityLabel={`${Math.round(pct * 100)} percent ${sub ?? ''}`}>
      <Svg width={size} height={size} style={[StyleSheet.absoluteFill, { transform: [{ rotate: '-90deg' }] }]}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.card} strokeOpacity={0.7} strokeWidth={4} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={colors.ink}
          strokeWidth={4}
          fill="none"
          strokeDasharray={`${c}`}
          strokeDashoffset={c * (1 - Math.max(0, Math.min(1, pct)))}
          strokeLinecap="round"
        />
      </Svg>
      <T v="smallBold" style={{ fontSize: 13 }}>
        {label}
      </T>
      {!!sub && (
        <T v="caption" c="textSecondary" style={{ fontSize: 9.5, lineHeight: 11 }}>
          {sub}
        </T>
      )}
    </View>
  );
}
