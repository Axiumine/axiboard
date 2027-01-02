// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { FileGroup } from '@/files/file-rows';
import { colors, spacing } from '@/theme';

/** The title of a section of the Files page; a project's has the menu that pins it to the top, where the computer can. */
export function FileSectionTitle({ title, group, onMenu }: { title: string; group?: FileGroup; onMenu?: (group: FileGroup) => void }) {
  if (!group || !onMenu) return <Text style={[styles.title, styles.alone]}>{title}</Text>;
  const open = () => onMenu(group);
  return (
    <View style={styles.line}>
      <Pressable onLongPress={open} style={styles.name} accessibilityRole="header">
        {group.pinned ? <Ionicons name="pin" size={12} color={colors.textFaint} /> : null}
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
      </Pressable>
      <Pressable onPress={open} hitSlop={10} accessibilityRole="button" accessibilityLabel={`More for ${title}`}>
        <Ionicons name="ellipsis-horizontal" size={16} color={colors.textDim} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs },
  name: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 },
  title: { flexShrink: 1, color: colors.textFaint, fontSize: 12, fontWeight: '600', textTransform: 'uppercase' },
  alone: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs },
});
