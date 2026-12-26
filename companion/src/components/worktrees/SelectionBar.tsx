// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from '@/theme';

/** What can be done with the ticked worktrees, while the Worktrees tab is picking them. */
export function SelectionBar({ count, onAll, onClear, onRemove, onCancel }: {
  count: number; onAll: () => void; onClear: () => void; onRemove: () => void; onCancel: () => void;
}) {
  return (
    <View style={styles.bar}>
      <Text style={styles.count}>{count} selected</Text>
      <Action label="Select all shown" onPress={onAll} />
      <Action label="Clear" onPress={onClear} disabled={!count} />
      <Action label={count ? `Remove ${count}…` : 'Remove…'} onPress={onRemove} disabled={!count} danger />
      <Action label="Cancel" onPress={onCancel} />
    </View>
  );
}

function Action({ label, onPress, disabled, danger }: { label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} style={[styles.action, disabled && styles.off]} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }}>
      <Text style={[styles.text, danger && styles.danger]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  count: { flex: 1, color: colors.textDim, fontSize: 13 },
  action: { paddingVertical: spacing.sm, paddingHorizontal: spacing.sm, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
  off: { opacity: 0.4 },
  text: { color: colors.accent, fontSize: 13 },
  danger: { color: colors.danger },
});
