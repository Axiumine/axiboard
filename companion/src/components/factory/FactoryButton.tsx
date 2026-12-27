// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text } from 'react-native';

import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';

/** The button of the Factory tab: a label on a raised pill, dimmed while the tab waits for the computer. */
export function FactoryButton({
  label,
  onPress,
  disabled,
  danger,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** Says which button it is when several on a screen have the same label. */
  accessibilityLabel?: string;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.button, disabled && styles.off, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled: !!disabled }}>
      <Text style={[styles.text, danger && { color: colors.danger }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: ON_COMPUTER ? 40 : 44, justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: 8, backgroundColor: colors.raised },
  text: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  off: { opacity: 0.4 },
  pressed: { opacity: 0.6 },
});
