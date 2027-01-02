// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fitNote } from '@/terminal/defaults';
import { colors, spacing } from '@/theme';

/** The line shown while the terminal has this screen's size, which the computer's terminal has too. */
export function FitNote({ computer, onOff }: { computer: string | undefined; onOff: () => void }) {
  return (
    <View style={styles.note}>
      <Ionicons name="resize-outline" size={16} color={colors.attention} />
      <Text style={styles.noteText} numberOfLines={2}>
        {fitNote(computer)}
      </Text>
      <Pressable onPress={onOff} hitSlop={8} style={styles.noteAction} accessibilityRole="button">
        <Text style={styles.noteActionText}>Turn off</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  note: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, backgroundColor: 'rgba(224,160,80,0.12)', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(224,160,80,0.3)' },
  noteText: { flex: 1, color: colors.attention, fontSize: 13 },
  noteAction: { minHeight: 44, justifyContent: 'center' },
  noteActionText: { color: colors.attention, fontSize: 15, fontWeight: '700' },
});
