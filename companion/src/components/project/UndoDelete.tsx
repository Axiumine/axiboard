// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from '@/theme';
import { changePlan, type Deleted } from './usePlanWrites';

/** What was deleted from the plan last, with Undo: at the foot of the tab, in sight wherever its list is scrolled. */
export function UndoDelete({ deleted, onGone, onChanged }: { deleted: Deleted; onGone: () => void; onChanged: () => void }) {
  const undo = async () => {
    if (await changePlan(deleted.projectId, { op: 'restore', id: deleted.id })) onGone();
    onChanged();
  };
  return (
    <View style={styles.bar} accessibilityLiveRegion="polite">
      <Text style={styles.text} numberOfLines={2}>{`Deleted “${deleted.text}”.`}</Text>
      <Pressable onPress={undo} hitSlop={10} accessibilityRole="button">
        <Text style={styles.undo}>Undo</Text>
      </Pressable>
      <Pressable onPress={onGone} hitSlop={10} accessibilityRole="button" accessibilityLabel="Dismiss">
        <Text style={styles.text}>×</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.raised, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  text: { flexShrink: 1, flexGrow: 0, color: colors.textDim, fontSize: 14 },
  undo: { color: colors.accent, fontSize: 15, fontWeight: '600' },
});
