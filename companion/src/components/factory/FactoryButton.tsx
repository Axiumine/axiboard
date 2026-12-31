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
  small,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** Says which button it is when several on a screen have the same label. */
  accessibilityLabel?: string;
  /** In a computer's band over a session. */
  small?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={small ? { top: 8, bottom: 8 } : undefined}
      style={({ pressed }) => [styles.button, small && styles.small, disabled && styles.off, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
    >
      <Text style={[styles.text, small && styles.smallText, danger && { color: colors.danger }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: ON_COMPUTER ? 40 : 44, justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: 6, backgroundColor: colors.raised },
  text: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  small: { minHeight: 26, paddingVertical: 2, paddingHorizontal: spacing.sm },
  smallText: { fontSize: 12 },
  off: { opacity: 0.4 },
  pressed: { opacity: 0.6 },
});
