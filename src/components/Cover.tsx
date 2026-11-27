import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { CATEGORY_PHOTOS, servicePhoto } from '@/lib/photos';
import type { CoverPattern, Laundry, ServiceCategory, ServiceItem } from '@/lib/types';

/**
 * Real photos for laundry listings, chosen by the cover icon. Each demo laundry has its own icon,
 * and the cover presets offered at partner sign-up map onto the same photos.
 */
const PHOTOS: Record<string, number> = {
  water: require('@/assets/images/laundries/boutique.jpg'),
  shirt: require('@/assets/images/laundries/dry-cleaner.jpg'),
  leaf: require('@/assets/images/laundries/eco.jpg'),
  sunny: require('@/assets/images/laundries/laundromat.jpg'),
  flower: require('@/assets/images/laundries/delicates.jpg'),
  bed: require('@/assets/images/laundries/bulky.jpg'),
  boat: require('@/assets/images/laundries/shoes-tailor.jpg'),
  happy: require('@/assets/images/laundries/baby.jpg'),
  sparkles: require('@/assets/images/laundries/laundromat.jpg'),
};
export const coverPhoto = (cover: Laundry['cover']) => PHOTOS[cover.icon];

const W = 400;
const H = 240;

function Pattern({ pattern }: { pattern: CoverPattern }) {
  const stroke = 'rgba(255,255,255,0.22)';
  const fill = 'rgba(255,255,255,0.12)';
  switch (pattern) {
    case 'bubbles':
      return (
        <>
          {[[60, 180, 46], [130, 70, 28], [250, 200, 64], [330, 60, 38], [370, 170, 20], [200, 30, 14], [30, 60, 12], [300, 130, 10]].map(([cx, cy, r], i) => (
            <Circle key={i} cx={cx} cy={cy} r={r} fill={i % 2 ? 'none' : fill} stroke={stroke} strokeWidth={1.5} />
          ))}
        </>
      );
    case 'waves':
      return (
        <>
          {[40, 80, 120, 160, 200].map((y, i) => (
            <Path key={i} d={`M-20 ${y} C 60 ${y - 34}, 120 ${y + 34}, 200 ${y} S 340 ${y - 34}, 420 ${y}`} stroke={stroke} strokeWidth={i === 2 ? 14 : 2} fill="none" opacity={i === 2 ? 0.5 : 1} />
          ))}
        </>
      );
    case 'stripes':
      return (
        <>
          {Array.from({ length: 14 }, (_, i) => (
            <Line key={i} x1={i * 42 - 120} y1={H + 10} x2={i * 42 + 40} y2={-10} stroke={stroke} strokeWidth={i % 3 === 0 ? 12 : 2} opacity={i % 3 === 0 ? 0.45 : 1} />
          ))}
        </>
      );
    case 'rings':
      return (
        <>
          {[30, 60, 90, 120, 150, 180].map((r, i) => (
            <Circle key={i} cx={320} cy={50} r={r} fill="none" stroke={stroke} strokeWidth={i % 2 ? 1.5 : 8} opacity={i % 2 ? 1 : 0.45} />
          ))}
        </>
      );
    case 'grid':
      return (
        <>
          {Array.from({ length: 9 }, (_, r) =>
            Array.from({ length: 14 }, (_, c) => <Circle key={`${r}-${c}`} cx={c * 32 + 8} cy={r * 30 + 8} r={(r + c) % 4 === 0 ? 7 : 2.5} fill={(r + c) % 4 === 0 ? fill : stroke} />),
          )}
        </>
      );
    case 'arcs':
    default:
      return (
        <>
          {[0, 1, 2, 3, 4].map((i) => (
            <Path key={i} d={`M ${-40 + i * 90} ${H + 20} Q ${60 + i * 90} ${-40 + i * 10}, ${200 + i * 90} ${H + 20}`} stroke={stroke} strokeWidth={i % 2 ? 2 : 10} fill="none" opacity={i % 2 ? 1 : 0.45} />
          ))}
        </>
      );
  }
}

/** Listing cover: the laundry's photo, or generated art when there is none. */
export function Cover({ cover, height = 150, style, iconSize, children, rounded = 20 }: { cover: Laundry['cover']; height?: number; style?: StyleProp<ViewStyle>; iconSize?: number; children?: React.ReactNode; rounded?: number }) {
  const photo = coverPhoto(cover);
  return (
    <View style={[{ height, borderRadius: rounded, overflow: 'hidden', backgroundColor: cover.colors[0] }, style]}>
      {/* Decorative layer only: hidden from screen readers. Children (badges, buttons) stay accessible. */}
      <View style={StyleSheet.absoluteFill} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {photo ? (
          <>
            <Image source={photo} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
            <LinearGradient colors={['rgba(0,0,0,0.38)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.12)']} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
          </>
        ) : (
          <>
            <LinearGradient colors={cover.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" style={StyleSheet.absoluteFill}>
              <Pattern pattern={cover.pattern} />
            </Svg>
            <View style={{ position: 'absolute', right: -18, bottom: -22, opacity: 0.22 }}>
              <Ionicons name={cover.icon as keyof typeof Ionicons.glyphMap} size={iconSize ?? height * 0.95} color="#fff" />
            </View>
          </>
        )}
      </View>
      {children}
    </View>
  );
}

export function Monogram({ cover, size = 52 }: { cover: Laundry['cover']; size?: number }) {
  const photo = coverPhoto(cover);
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: cover.colors[0] }} accessible={false}>
      {photo ? (
        <Image source={photo} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <>
          <LinearGradient colors={cover.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <Ionicons name={cover.icon as keyof typeof Ionicons.glyphMap} size={size * 0.5} color="#fff" />
        </>
      )}
    </View>
  );
}

/** Rounded photo thumbnail for a service item (or a whole category). */
export function ServiceThumb({ service, category, size = 64, dim }: { service?: Pick<ServiceItem, 'id' | 'name' | 'category'>; category?: ServiceCategory; size?: number; dim?: boolean }) {
  const source = service ? servicePhoto(service) : category ? CATEGORY_PHOTOS[category] : undefined;
  if (!source) return null;
  return (
    <View style={{ width: size, height: size, borderRadius: Math.round(size * 0.22), overflow: 'hidden', backgroundColor: '#E2EBF0', opacity: dim ? 0.5 : 1 }} accessible={false} importantForAccessibility="no-hide-descendants">
      <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
    </View>
  );
}
