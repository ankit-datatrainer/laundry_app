import { Ionicons } from '@expo/vector-icons';
import React, { ReactNode, useEffect } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import Animated, { FadeIn, FadeInUp, FadeOutUp, SlideInDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { radius, shadow, spacing, useTheme } from '@/theme';

import { Button, IconButton, Row, T, haptic } from './ui';

/* ------------------------------ Bottom sheet ------------------------------ */

export function Sheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
  scroll = true,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  scroll?: boolean;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Close" accessibilityRole="button" onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.overlay }} />
        <Animated.View
          entering={SlideInDown.duration(280)}
          accessibilityViewIsModal
          style={{ backgroundColor: colors.bgElevated, borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, maxHeight: '90%', paddingBottom: Math.max(insets.bottom, spacing.lg), width: '100%', maxWidth: 560, alignSelf: 'center' }}>
          <View style={{ alignItems: 'center', paddingTop: spacing.sm }}>
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong }} />
          </View>
          {(title || subtitle) && (
            <Row between style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.sm }} center={false}>
              <View style={{ flex: 1, paddingRight: spacing.md }}>
                {!!title && (
                  <T v="h2" accessibilityRole="header">
                    {title}
                  </T>
                )}
                {!!subtitle && (
                  <T v="small" c="textSecondary" style={{ marginTop: 2 }}>
                    {subtitle}
                  </T>
                )}
              </View>
              <IconButton name="close" label="Close" tone="muted" size={36} onPress={onClose} />
            </Row>
          )}
          {scroll ? (
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingVertical: spacing.md }}>
              {children}
            </ScrollView>
          ) : (
            <View style={{ paddingHorizontal: spacing.xl, paddingVertical: spacing.md }}>{children}</View>
          )}
          {footer && <View style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.sm }}>{footer}</View>}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* --------------------------------- Toast --------------------------------- */

type ToastTone = 'success' | 'error' | 'info';
const useToastStore = create<{ msg: { id: number; text: string; tone: ToastTone } | null; show: (text: string, tone?: ToastTone) => void; hide: () => void }>((set) => ({
  msg: null,
  show: (text, tone = 'success') => set({ msg: { id: Date.now(), text, tone } }),
  hide: () => set({ msg: null }),
}));

export const toast = (text: string, tone: ToastTone = 'success') => {
  haptic(tone === 'error' ? 'warn' : 'success');
  useToastStore.getState().show(text, tone);
};

export function ToastHost() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const msg = useToastStore((s) => s.msg);
  const hide = useToastStore((s) => s.hide);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(hide, 2800);
    return () => clearTimeout(t);
  }, [msg, hide]);
  if (!msg) return null;
  const icon = msg.tone === 'success' ? 'checkmark-circle' : msg.tone === 'error' ? 'alert-circle' : 'information-circle';
  const tint = msg.tone === 'success' ? colors.accent : msg.tone === 'error' ? '#FF9B9B' : '#9EC1FF';
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + spacing.sm, left: 0, right: 0, alignItems: 'center', zIndex: 1000 }}>
      <Animated.View
        key={msg.id}
        entering={FadeInUp.duration(220)}
        exiting={FadeOutUp.duration(180)}
        accessibilityLiveRegion="assertive"
        accessibilityRole="alert"
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: '#101A17', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderRadius: radius.lg, maxWidth: 520, marginHorizontal: spacing.xl, ...shadow('#000', 3) }}>
        <Ionicons name={icon} size={20} color={tint} />
        <T v="smallBold" c="#FFFFFF" style={{ flexShrink: 1 }}>
          {msg.text}
        </T>
      </Animated.View>
    </View>
  );
}

/* --------------------------------- Dialog -------------------------------- */

interface DialogOpts {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string | null;
  destructive?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
}
const useDialogStore = create<{ current: (DialogOpts & { resolve: (v: boolean) => void }) | null }>(() => ({ current: null }));

/** Cross-platform confirm dialog (React Native's Alert is a no-op on web). */
export const confirm = (opts: DialogOpts) =>
  new Promise<boolean>((resolve) => {
    useDialogStore.setState({ current: { ...opts, resolve } });
  });

export function DialogHost() {
  const { colors } = useTheme();
  const current = useDialogStore((s) => s.current);
  const done = (v: boolean) => {
    current?.resolve(v);
    useDialogStore.setState({ current: null });
  };
  return (
    <Modal visible={!!current} transparent animationType="fade" onRequestClose={() => done(false)} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center', padding: spacing.xxl }}>
        {current && (
          <Animated.View entering={ZoomIn.duration(180)} accessibilityViewIsModal accessibilityRole="alert" style={{ width: '100%', maxWidth: 380, backgroundColor: colors.bgElevated, borderRadius: radius.xxl, padding: spacing.xxl, gap: spacing.md }}>
            {current.icon && (
              <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: current.destructive ? colors.dangerSoft : colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={current.icon} size={26} color={current.destructive ? colors.danger : colors.onPrimarySoft} />
              </View>
            )}
            <T v="h2">{current.title}</T>
            {!!current.message && <T c="textSecondary">{current.message}</T>}
            <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
              <Button label={current.confirmLabel ?? 'OK'} variant={current.destructive ? 'danger' : 'primary'} size="md" onPress={() => done(true)} />
              {current.cancelLabel !== null && <Button label={current.cancelLabel ?? 'Cancel'} variant="secondary" size="md" onPress={() => done(false)} />}
            </View>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}

export const FadeView = ({ children, delay = 0 }: { children: ReactNode; delay?: number }) => <Animated.View entering={FadeIn.duration(320).delay(delay)}>{children}</Animated.View>;
