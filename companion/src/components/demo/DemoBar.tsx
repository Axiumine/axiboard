// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { closeDemo } from '@/demo/open';
import { colors, spacing } from '@/theme';

/** Under every screen of the demo: that it is one, and the way out. */
export function DemoBar() {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom + spacing.xs }]}>
      <View style={styles.tag}>
        <Text style={styles.tagText}>DEMO</Text>
      </View>
      <Text style={styles.text} numberOfLines={1}>
        Sample data, no computer
      </Text>
      <Pressable onPress={closeDemo} hitSlop={10} style={styles.leave} accessibilityRole="button">
        <Text style={styles.leaveText}>Leave demo</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.xs, backgroundColor: colors.raised, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  tag: { borderRadius: 4, borderWidth: 1, borderColor: colors.attention, paddingHorizontal: 6 },
  tagText: { color: colors.attention, fontSize: 12, fontWeight: '700', letterSpacing: 0.6 },
  text: { flex: 1, color: colors.textDim, fontSize: 12 },
  leave: { minHeight: 32, justifyContent: 'center' },
  leaveText: { color: colors.accent, fontSize: 13, fontWeight: '600' },
});
