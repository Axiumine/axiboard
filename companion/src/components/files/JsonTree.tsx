// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { jsonRows, readJson, type JsonRow } from '@/files/json-tree';
import { colors, spacing } from '@/theme';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });
const START: ReadonlySet<string> = new Set(['']);
const MOST_SHOWN = 500;

const HUES: Partial<Record<JsonRow['kind'], string>> = { string: colors.running, number: colors.attention, boolean: colors.accent, null: colors.textFaint };

function Row({ row, onToggle }: { row: JsonRow; onToggle: (id: string) => void }) {
  const isBranch = row.kind === 'object' || row.kind === 'array';
  return (
    <Pressable onPress={row.isOpen === null ? undefined : () => onToggle(row.id)} style={[styles.row, { paddingLeft: spacing.md + row.depth * 14 }]} accessibilityRole={row.isOpen === null ? undefined : 'button'} accessibilityState={row.isOpen === null ? undefined : { expanded: row.isOpen }}>
      <View style={styles.arrow}>{row.isOpen === null ? null : <Ionicons name={row.isOpen ? 'chevron-down' : 'chevron-forward'} size={13} color={colors.textDim} />}</View>
      <Text style={styles.text} numberOfLines={isBranch ? 1 : 6} selectable={!isBranch}>
        {row.name === null ? null : <Text style={styles.name}>{`${row.name}: `}</Text>}
        <Text style={isBranch ? styles.size : { color: HUES[row.kind] }}>{row.kind === 'string' ? JSON.stringify(row.text.slice(0, MOST_SHOWN)) : row.text}</Text>
      </Text>
    </Pressable>
  );
}

/** A JSON file as a tree; one that is broken says where, and `onGoTo` leads there in its source. */
export function JsonTree({ content, comments, onGoTo }: { content: string; comments: boolean; onGoTo: (line: number) => void }) {
  const read = useMemo(() => readJson(content, { comments }), [content, comments]);
  const [open, setOpen] = useState(START);
  const rows = useMemo(() => (read.ok ? jsonRows(read, open) : []), [read, open]);
  if (!read.ok) {
    return (
      <View style={styles.broken}>
        <Text style={styles.message}>{`This is not JSON: ${read.message}, line ${read.line}.`}</Text>
        <Pressable onPress={() => onGoTo(read.line)} accessibilityRole="button">
          <Text style={styles.link}>Go to the line</Text>
        </Pressable>
      </View>
    );
  }
  const toggle = (id: string) => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpen(next);
  };
  return <FlatList data={rows} keyExtractor={(row) => row.id} renderItem={({ item }) => <Row row={item} onToggle={toggle} />} style={styles.list} contentContainerStyle={styles.content} />;
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  content: { paddingVertical: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', minHeight: 28, paddingVertical: 4, paddingRight: spacing.md },
  arrow: { width: 18, paddingTop: 2 },
  text: { flex: 1, color: colors.text, fontSize: 13, lineHeight: 19, fontFamily: mono },
  name: { color: colors.text },
  size: { color: colors.textFaint },
  broken: { padding: spacing.lg, gap: spacing.md },
  message: { color: colors.textDim, fontSize: 14 },
  link: { color: colors.accent, fontSize: 15, fontWeight: '600' },
});
