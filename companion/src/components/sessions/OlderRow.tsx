// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { askToArchive, countOf, sessionsOf } from '@/sessions/archive-many';
import type { Card } from '@/sessions/view';
import { chrome, colors, spacing } from '@/theme';

/** "+ N older" at the end of a group: a tap shows them, and the button archives them all, once asked. */
export function OlderRow({ cards, inset = true, onShow }: { cards: readonly Card[]; /** As far in as the rows of a list. */ inset?: boolean; onShow: () => void }) {
  const sessions = sessionsOf(cards);
  return (
    <View style={styles.row}>
      <Pressable onPress={onShow} style={({ pressed }) => [styles.show, inset && styles.inset, pressed && styles.pressed]} accessibilityRole="button">
        <Text style={styles.text}>{`+ ${cards.length} older`}</Text>
      </Pressable>
      {sessions.length ? (
        <Pressable onPress={() => askToArchive(`Archive all ${countOf(sessions.length, 'older session')}?`, sessions)} style={({ pressed }) => [styles.archive, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Archive all older sessions">
          <Ionicons name="archive-outline" size={16} color={colors.textDim} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: spacing.sm },
  show: { flex: 1, paddingVertical: spacing.md },
  inset: { paddingHorizontal: spacing.lg },
  text: { color: colors.accent, fontSize: 13 },
  archive: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  pressed: { backgroundColor: chrome.list.pressed ?? colors.surface },
});
