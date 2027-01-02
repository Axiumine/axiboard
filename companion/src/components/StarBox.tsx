// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { starPrompt } from '@/store/star';
import { colors, spacing } from '@/theme';

/** The box that asks for a star on GitHub, at the foot of the projects list, as on the computer. store/star.ts says when. */
export function StarBox({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.box, style]}>
      <View style={styles.head}>
        <View style={styles.copy}>
          <Text style={styles.title}>Enjoying Axiboard?</Text>
          <Text style={styles.sub}>A star on GitHub helps others find it.</Text>
        </View>
        <Pressable onPress={() => starPrompt.close()} style={({ pressed }) => [styles.close, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Close">
          <Ionicons name="close" size={16} color={colors.textFaint} />
        </Pressable>
      </View>
      <Pressable onPress={() => starPrompt.star()} style={({ pressed }) => [styles.star, pressed && styles.pressed]} accessibilityRole="link" accessibilityLabel="Star on GitHub">
        <Ionicons name="star" size={14} color={colors.accent} />
        <Text style={styles.starText}>Star on GitHub</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.surface, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'flex-start' },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  sub: { color: colors.textDim, fontSize: 13 },
  close: { width: 44, height: 44, marginTop: -spacing.sm, marginRight: -spacing.sm, alignItems: 'center', justifyContent: 'center' },
  star: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 6, borderWidth: 1, borderColor: colors.border },
  starText: { color: colors.text, fontSize: 15 },
  pressed: { opacity: 0.6 },
});
