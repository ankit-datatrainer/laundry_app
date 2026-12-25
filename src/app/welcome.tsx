import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, type Href } from 'expo-router';
import React, { useRef, useState } from 'react';
import { NativeScrollEvent, NativeSyntheticEvent, Pressable, ScrollView, ScrollViewInstance, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Image } from 'expo-image';

import { Float, PhotoArt, Scribble } from '@/components/Illustrations';
import { Button, T, haptic } from '@/components/ui';
import { Brand } from '@/config/brand';
import { useApp } from '@/store';
import { fonts, spacing, typography, useTheme } from '@/theme';

type Photo = React.ComponentProps<typeof PhotoArt>;
type Slide = { key: string; photo?: Omit<Photo, 'size'>; lead?: string; title: string; body: string };

const SLIDES: Slide[] = [
  {
    key: 'hero',
    lead: 'Transforms the',
    title: 'way you care for your clothes',
    body: 'Laundry, dry cleaning and pressing from the best local cleaners, picked up and delivered to your door.',
  },
  {
    key: 'book',
    photo: {
      source: require('@/assets/images/onboarding/bag.png'),
      label: 'A canvas laundry bag full of clothes',
      card: { icon: 'calendar', tone: 'orange', title: 'Pickup booked', sub: 'Tomorrow, 9 – 11 AM' },
    },
    lead: 'Book in',
    title: 'under a minute',
    body: 'Choose a laundry you love, pick a pickup window that suits you, and leave your bag at the door.',
  },
  {
    key: 'track',
    photo: {
      source: require('@/assets/images/onboarding/scooter.png'),
      label: 'An electric delivery scooter',
      card: { icon: 'navigate', tone: 'sky', title: 'Out for delivery', sub: 'Arriving in 12 min' },
    },
    lead: 'Track',
    title: 'every step, live',
    body: 'From your door to the wash and back again. Know exactly when your driver arrives.',
  },
  {
    key: 'price',
    photo: {
      source: require('@/assets/images/onboarding/scale.png'),
      label: 'Folded clothes on a scale',
      card: { icon: 'scale', tone: 'orange', title: '23.4 lb × $1.95', sub: 'You pay $45.63' },
    },
    lead: 'Pay only',
    title: 'for what the scale says',
    body: 'Clear prices per pound or per item, no surprises, and garment protection on every order.',
  },
];

export function Logo({ dark }: { dark?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} accessible accessibilityLabel={Brand.name}>
      <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: dark ? '#111416' : colors.ink, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="water" size={18} color={colors.accent} />
      </View>
      <Text allowFontScaling={false} style={{ fontFamily: fonts.bold, fontSize: 21, letterSpacing: -0.6, color: colors.text }}>
        {Brand.name}
      </Text>
    </View>
  );
}

function Headline({ lead, title, center }: { lead?: string; title: string; center?: boolean }) {
  const { colors } = useTheme();
  const [box, setBox] = useState({ w: 0, h: 0 });
  return (
    <View style={{ alignItems: center ? 'center' : 'flex-start' }} accessible accessibilityRole="header" accessibilityLabel={`${lead ?? ''} ${title}`}>
      {!!lead && (
        <View onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} style={{ alignSelf: center ? 'center' : 'flex-start', marginLeft: center ? 0 : 6 }}>
          <Scribble width={box.w} height={box.h} color={colors.sky} />
          <Text maxFontSizeMultiplier={1.2} style={[typography.hero, { color: colors.sky, fontSize: 34, lineHeight: 40 }]}>
            {lead}
          </Text>
        </View>
      )}
      <Text maxFontSizeMultiplier={1.2} style={[typography.hero, { color: colors.text, fontSize: 34, lineHeight: 40, marginTop: 4, textAlign: center ? 'center' : 'left' }]}>
        {title}
      </Text>
    </View>
  );
}

export default function Welcome() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const hasOnboarded = useApp((s) => s.hasOnboarded);
  const completeOnboarding = useApp((s) => s.completeOnboarding);
  const scroller = useRef<ScrollViewInstance>(null);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [index, setIndex] = useState(0);
  const total = SLIDES.length + 1; // feature slides + get started
  const last = total - 1;

  const goTo = (i: number, animated = true) => {
    const next = Math.max(0, Math.min(last, i));
    scroller.current?.scrollTo({ x: next * width, animated });
    setIndex(next);
    if (next === last) completeOnboarding();
  };
  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return;
    const i = Math.round(e.nativeEvent.contentOffset.x / width);
    if (i !== index) haptic('select');
    setIndex(i);
    if (i === last) completeOnboarding();
  };
  const go = (path: '/sign-up' | '/sign-in' | '/partner-signup') => {
    completeOnboarding();
    router.push(path);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <LinearGradient
        colors={isDark ? ['#123247', colors.bg] : ['#C7E3F3', colors.bg]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 0.7 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Top bar */}
      <View style={{ paddingTop: insets.top + spacing.sm, paddingHorizontal: spacing.xl, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 56 + insets.top }}>
        <Logo />
        {index < last && (
          <Pressable onPress={() => goTo(last)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Skip introduction" style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 }}>
            <T v="smallBold" c="textSecondary">
              Skip
            </T>
          </Pressable>
        )}
      </View>

      <ScrollView
        ref={scroller}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
        onScrollEndDrag={onScrollEnd}
        scrollEventThrottle={16}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          setWidth(w);
          setHeight(e.nativeEvent.layout.height);
          // Returning visitors skip straight to "Create account / Log in".
          if (hasOnboarded && index === 0) requestAnimationFrame(() => (scroller.current?.scrollTo({ x: last * w, animated: false }), setIndex(last)));
        }}
        style={{ flex: 1 }}>
        {/* Slides render once the page width is known, so text and the hand-drawn circle are measured at their final size. */}
        {!!width && SLIDES.map((s, i) => (
          <View key={s.key} style={{ width: width || 1, height: height || undefined, paddingHorizontal: spacing.xl }}>
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              {i === 0 ? (
                <View style={{ alignItems: 'center', justifyContent: 'flex-start', width: '100%', paddingTop: Math.round(width / 9) }}>
                  <Text
                    allowFontScaling={false}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    accessible={false}
                    style={{ position: 'absolute', top: 0, left: -spacing.xl, right: -spacing.xl, textAlign: 'center', fontFamily: fonts.bold, fontSize: Math.round(width / 4.7), lineHeight: Math.round(width / 4.2), letterSpacing: -2, color: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.92)' }}>
                    Laundry
                  </Text>
                  <Float distance={10} duration={3000}>
                    <Image source={require('@/assets/images/onboarding/shirt.png')} style={{ width: Math.min(320, width * 0.82), height: Math.min(320, width * 0.82) }} contentFit="contain" accessibilityLabel="A crisp white dress shirt" />
                  </Float>
                </View>
              ) : (
                <Animated.View entering={FadeIn.duration(400)}>{s.photo && <PhotoArt {...s.photo} size={Math.min(300, width * 0.74)} />}</Animated.View>
              )}
            </View>
            <View style={{ paddingBottom: spacing.lg, gap: spacing.md }}>
              <Headline lead={s.lead} title={s.title} />
              <T c="textSecondary" style={{ fontSize: 15.5, lineHeight: 23, maxWidth: 360 }}>
                {s.body}
              </T>
            </View>
          </View>
        ))}

        {/* Final slide: create an account or log in */}
        {!!width && <View style={{ width: width || 1, height: height || undefined, paddingHorizontal: spacing.xl, justifyContent: 'center' }}>
          <View style={{ alignItems: 'center', marginBottom: spacing.xxl }}>
            <Float distance={8}>
              <Image source={require('@/assets/images/onboarding/folded.png')} style={{ width: Math.min(250, width * 0.62), height: Math.min(250, width * 0.62) }} contentFit="contain" accessibilityLabel="A neat stack of freshly folded laundry" />
            </Float>
          </View>
          <Headline lead="Fresh laundry" title="starts here." />
          <T c="textSecondary" style={{ marginTop: spacing.md, fontSize: 15.5, lineHeight: 23 }}>
            Create a free account in seconds. No verification code needed. Your first order is 20% off with code FRESH20.
          </T>
        </View>}
      </ScrollView>

      {/* Footer */}
      <View style={{ paddingHorizontal: spacing.xl, paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.sm, paddingTop: spacing.sm, gap: spacing.md }}>
        <View style={{ flexDirection: 'row', gap: 6, alignSelf: index === last ? 'center' : 'flex-start' }} accessible accessibilityLabel={`Page ${index + 1} of ${total}`}>
          {Array.from({ length: total }, (_, i) => (
            <Pressable key={i} onPress={() => goTo(i)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Go to page ${i + 1}`}>
              <View style={{ width: i === index ? 26 : 8, height: 8, borderRadius: 4, backgroundColor: i === index ? colors.ink : colors.borderStrong }} />
            </Pressable>
          ))}
        </View>
        {index < last ? (
          <Button label={index === 0 ? 'Get started' : 'Next'} iconRight="arrow-forward" variant="ink" onPress={() => goTo(index + 1)} />
        ) : (
          <Animated.View entering={FadeInDown.duration(300)} style={{ gap: spacing.sm }}>
            <Button label="Create an account" variant="ink" onPress={() => go('/sign-up')} />
            <Button label="Log in" variant="secondary" onPress={() => go('/sign-in')} />
            <Button label="Drive with Crisply" variant="ghost" icon="car-outline" onPress={() => router.push('/sign-up?drive=1' as Href)} />
            <Pressable onPress={() => go('/partner-signup')} accessibilityRole="button" hitSlop={8} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
              <T v="small" c="textSecondary">
                Run a laundry?{' '}
                <T v="smallBold" c="text" style={{ textDecorationLine: 'underline' }}>
                  Become a partner
                </T>
              </T>
            </Pressable>
          </Animated.View>
        )}
      </View>
    </View>
  );
}

