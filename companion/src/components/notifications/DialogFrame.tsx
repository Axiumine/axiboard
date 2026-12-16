// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useWindowInsets } from '@/layout/bottomInset';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';

/**
 * A dialog of the notification center: from the bottom of a phone's screen,
 * above the keyboard, or a card in the middle of a computer's window. `children`
 * is what it shows, `actions` the buttons under it.
 */
export function DialogFrame({ title, children, actions, onClose }: { title: string; children: ReactNode; actions: ReactNode; onClose: () => void }) {
  const insets = useWindowInsets();
  return (
    <Modal visible transparent animationType={ON_COMPUTER ? 'none' : 'slide'} onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.screen, ON_COMPUTER && styles.middle]}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.dialog, ON_COMPUTER ? styles.card : { paddingBottom: insets.bottom + spacing.md }]} role="dialog" accessibilityLabel={title}>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          {children}
          <View style={styles.actions}>{actions}</View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** A button of the dialog: quiet, or its main one. */
export function DialogButton({ label, onPress, main, accessibilityLabel }: { label: string; onPress: () => void; main?: boolean; accessibilityLabel?: string }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.button, main && styles.main, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      <Text style={[styles.buttonText, main && styles.mainText]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'flex-end' },
  middle: { justifyContent: 'center', alignItems: 'center' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.5)' },
  dialog: {
    maxHeight: '88%', flexShrink: 1, gap: spacing.md, padding: spacing.lg, backgroundColor: colors.raised, borderTopLeftRadius: 14, borderTopRightRadius: 14,
  },
  card: { width: 480, maxWidth: '92%', borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, boxShadow: '0 8px 28px rgba(0,0,0,0.45)' },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  button: { minHeight: ON_COMPUTER ? 34 : 44, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: 8 },
  main: { backgroundColor: 'rgba(128,136,255,0.14)', paddingHorizontal: spacing.lg },
  buttonText: { color: colors.textDim, fontSize: 15, fontWeight: '600' },
  mainText: { color: colors.accent },
  pressed: { opacity: 0.6 },
});
