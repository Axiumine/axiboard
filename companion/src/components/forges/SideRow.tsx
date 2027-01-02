// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, spacing } from '@/theme';

/** A line of a form or of a page's side: what it is, what it holds, and what a tap opens where it may be changed. `action` is a word in place of the arrow. */
export function SideRow({ title, value, empty, action, onPress }: { title: string; value: string; empty: string; action?: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={styles.row} accessibilityRole="button" accessibilityLabel={`${title}: ${value || empty}`} accessibilityHint={action}>
      <Text style={styles.title}>{title}</Text>
      <Text style={value ? styles.value : styles.empty} numberOfLines={3}>
        {value || empty}
      </Text>
      {!onPress ? null : action ? <Text style={styles.action}>{action}</Text> : <Ionicons name="chevron-down" size={15} color={colors.textFaint} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 40, paddingVertical: 4 },
  title: { color: colors.textDim, fontSize: 13, fontWeight: '600', width: 92 },
  value: { flex: 1, color: colors.text, fontSize: 15 },
  empty: { flex: 1, color: colors.textFaint, fontSize: 15 },
  action: { color: colors.accent, fontSize: 14 },
});
