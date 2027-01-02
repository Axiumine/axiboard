// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { useManyFiles, type ManyFiles } from '@/files/file-menu';
import type { FileRow } from '@/files/file-rows';
import { colors, spacing } from '@/theme';

/** What is done to the files ticked on the Files page, at its foot while there is a selection. */
export function FileSelectionBar({ rows, onDone }: { rows: readonly FileRow[]; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const actions = useManyFiles()(rows);
  const many = `${rows.length} ${rows.length === 1 ? 'file' : 'files'}`;
  const run = async ({ run: make }: ManyFiles) => {
    setBusy(true);
    await make();
    onDone();
  };
  const press = (action: ManyFiles) => {
    if (!action.destructive) return void run(action);
    const count = rows.filter(({ opened }) => opened).length;
    Alert.alert(`Remove ${count} ${count === 1 ? 'file' : 'files'} from the list?`, 'A pinned one is unpinned too. The files themselves stay on the computer.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void run(action) },
    ]);
  };
  const button = (label: string, onPress: () => void, color: string = colors.accent) => (
    <Pressable key={label} onPress={onPress} disabled={busy} hitSlop={8} style={busy && styles.off} accessibilityRole="button" accessibilityState={{ disabled: busy }}>
      <Text style={[styles.action, { color }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={styles.bar}>
      <Text style={styles.count} accessibilityLiveRegion="polite">
        {many}
      </Text>
      {actions.map((action) => button(action.label, () => press(action), action.destructive ? colors.danger : undefined))}
      {button('Cancel', onDone, colors.textDim)}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.lg, rowGap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.raised, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  count: { flexGrow: 1, color: colors.textDim, fontSize: 14 },
  action: { fontSize: 15, fontWeight: '600' },
  off: { opacity: 0.4 },
});
