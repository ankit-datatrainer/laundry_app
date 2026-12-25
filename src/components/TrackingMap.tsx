import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

import type { Order } from '@/lib/types';
import { SIM_STAGE_MS } from '@/store';
import { radius, useTheme } from '@/theme';

import { T } from './ui';

const W = 360;
const H = 210;
/** Route from the laundry (first point) to the customer's home (last point), along the stylised street grid. */
const ROUTE: [number, number][] = [
  [58, 158],
  [58, 112],
  [150, 112],
  [150, 62],
  [246, 62],
  [246, 112],
  [304, 112],
  [304, 58],
];

const segLengths = ROUTE.slice(1).map(([x, y], i) => Math.hypot(x - ROUTE[i][0], y - ROUTE[i][1]));
const total = segLengths.reduce((a, b) => a + b, 0);

function pointAt(t: number): [number, number] {
  let d = Math.min(1, Math.max(0, t)) * total;
  for (let i = 0; i < segLengths.length; i++) {
    if (d <= segLengths[i]) {
      const f = segLengths[i] ? d / segLengths[i] : 0;
      return [ROUTE[i][0] + (ROUTE[i + 1][0] - ROUTE[i][0]) * f, ROUTE[i][1] + (ROUTE[i + 1][1] - ROUTE[i][1]) * f];
    }
    d -= segLengths[i];
  }
  return ROUTE[ROUTE.length - 1];
}

/** Progress (0..1) of the driver along the current leg, plus a friendly ETA in minutes. */
export function useDriverProgress(order: Order) {
  const [now, setNow] = useState(() => Date.now());
  const moving = !order.pilot && (order.status === 'driver_to_pickup' || order.status === 'picked_up' || order.status === 'out_for_delivery');
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [moving]);
  if (!moving) return { moving, t: 0, etaMin: 0 };
  const start = order.timeline[order.timeline.length - 1]?.at ?? now;
  const duration = order.simulated ? SIM_STAGE_MS[order.status] ?? 30000 : 90000;
  const raw = (now - start) / duration;
  const t = order.simulated ? Math.min(1, raw) : Math.min(0.85, raw);
  return { moving, t, etaMin: Math.max(1, Math.round((1 - t) * 14)) };
}

/**
 * Stylised live map. It is an illustration driven by order status, not GPS:
 * swap for react-native-maps + driver location once a backend is connected.
 */
export function TrackingMap({ order, t }: { order: Order; t: number }) {
  const { colors, isDark } = useTheme();
  const toHome = order.status !== 'picked_up';
  const [x, y] = pointAt(toHome ? t : 1 - t);
  const d = ROUTE.map(([px, py], i) => `${i ? 'L' : 'M'}${px} ${py}`).join(' ');
  const block = isDark ? '#16201E' : '#E9E5DA';
  const park = isDark ? '#143026' : '#D5E8D4';
  const water = isDark ? '#12283A' : '#CFE3F2';
  const road = isDark ? '#0E1514' : '#F8F6F1';
  const laundry = ROUTE[0];
  const home = ROUTE[ROUTE.length - 1];
  return (
    <View style={{ aspectRatio: W / H, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: road, borderWidth: 1, borderColor: colors.border }} accessible accessibilityRole="image" accessibilityLabel={`Map showing your driver ${toHome ? 'heading to your address' : 'heading to the laundry'}`}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`}>
        <Rect x={0} y={0} width={W} height={H} fill={road} />
        {/* city blocks */}
        {[
          [-10, -10, 54, 108], [74, -10, 62, 58], [74, 62, 62, 36], [166, -10, 66, 58], [262, -10, 28, 108], [320, -10, 60, 108],
          [-10, 126, 54, 100], [74, 126, 62, 100], [166, 78, 66, 20], [166, 126, 66, 100], [262, 126, 118, 100],
        ].map(([bx, by, bw, bh], i) => (
          <Rect key={i} x={bx} y={by} width={bw} height={bh} rx={6} fill={i === 3 ? park : i === 10 ? water : block} />
        ))}
        {/* route */}
        <Path d={d} stroke={colors.primary} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity={0.28} />
        <Path d={d} stroke={colors.primary} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none" strokeDasharray={`${total}`} strokeDashoffset={toHome ? total * (1 - t) : 0} opacity={toHome ? 1 : 0.5} />
        {/* laundry + home pins */}
        <G>
          <Circle cx={laundry[0]} cy={laundry[1]} r={15} fill={colors.card} stroke={colors.borderStrong} strokeWidth={1.5} />
          <Circle cx={home[0]} cy={home[1]} r={15} fill={colors.ink} />
        </G>
        {/* driver */}
        <Circle cx={x} cy={y} r={17} fill={colors.accent} opacity={0.35} />
        <Circle cx={x} cy={y} r={11} fill={colors.accent} stroke={colors.onAccent} strokeWidth={2} />
      </Svg>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
        <PinIcon x={laundry[0]} y={laundry[1]} name="water" color={colors.primary} />
        <PinIcon x={home[0]} y={home[1]} name="home" color={colors.onInk} />
        <PinLabel x={laundry[0]} y={laundry[1] + 20} text="Laundry" />
        <PinLabel x={home[0]} y={home[1] - 38} text="You" />
      </View>
    </View>
  );
}

const PinIcon = ({ x, y, name, color }: { x: number; y: number; name: keyof typeof Ionicons.glyphMap; color: string }) => (
  <View style={{ position: 'absolute', left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`, marginLeft: -8, marginTop: -8 }}>
    <Ionicons name={name} size={16} color={color} />
  </View>
);

const PinLabel = ({ x, y, text }: { x: number; y: number; text: string }) => {
  const { colors } = useTheme();
  return (
    <View style={{ position: 'absolute', left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`, marginLeft: -30, width: 60, alignItems: 'center' }}>
      <View style={{ backgroundColor: colors.card, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, borderWidth: 1, borderColor: colors.border }}>
        <T v="caption" style={{ fontSize: 10.5 }}>
          {text}
        </T>
      </View>
    </View>
  );
};
