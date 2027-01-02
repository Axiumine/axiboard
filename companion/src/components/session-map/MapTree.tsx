// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The same cards as an indented list: for a phone, and for who reads better so.
import { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { treeRows, type TreeRow } from '@/session-map/index-nodes';
import { isLit, type MapModel } from '@/session-map/model';
import { nodeLabel } from '@/session-map/words';
import { colors, spacing } from '@/theme';
import { originSentence } from '@axiboard/shared/session-map/words';
import { CardBody, cardFrame } from './CardBody';

type Props = { model: MapModel; onPick: (id: string) => void; onMenu: (id: string) => void; onProject: (projectId: string) => void };

/** Deeper than this the rows are not moved further to the right. */
const DEEPEST = 6;
const STEP = 18;

function ProjectHead({ project, onMenu }: { project: Extract<TreeRow, { kind: 'project' }>['project']; onMenu: (id: string) => void }) {
  const { id, name } = project;
  return (
    <Pressable onLongPress={id ? () => onMenu(id) : undefined} style={styles.project} accessibilityRole="header" accessibilityHint={id ? 'Long press for the menu of the project' : undefined}>
      <Text style={styles.name}>{name}</Text>
    </Pressable>
  );
}

function NodeRow({ row: { seen, depth }, model: { chain, selected }, onPick, onMenu }: { row: Extract<TreeRow, { kind: 'node' }> } & Omit<Props, 'onProject'>) {
  const { id } = seen.node;
  const indent = Math.min(depth, DEEPEST) * STEP;
  return (
    <View style={{ paddingStart: indent }}>
      {depth ? <View style={[styles.elbow, { start: indent - 14 }]} pointerEvents="none" /> : null}
      <Pressable onPress={() => onPick(id)} onLongPress={() => onMenu(id)} style={[cardFrame(seen, selected === id), styles.row, !isLit(chain, seen) && styles.unlit]} accessibilityRole="button" accessibilityLabel={`${nodeLabel(seen)}, level ${depth + 1}`} accessibilityState={{ selected: selected === id }}>
        <CardBody seen={seen} />
      </Pressable>
    </View>
  );
}

export function MapTree({ model, onPick, onMenu, onProject }: Props) {
  const rows = useMemo(() => treeRows(model.seen.roots), [model.seen.roots]);
  const render = ({ item }: { item: TreeRow }) => {
    if (item.kind === 'project') return <ProjectHead project={item.project} onMenu={onProject} />;
    if (item.kind === 'origin') return <Text style={styles.origin}>{originSentence(item.root)}</Text>;
    return <NodeRow row={item} model={model} onPick={onPick} onMenu={onMenu} />;
  };
  return <FlatList data={rows} keyExtractor={(row) => row.key} renderItem={render} contentContainerStyle={styles.list} initialNumToRender={20} keyboardShouldPersistTaps="handled" />;
}

const styles = StyleSheet.create({
  list: { width: '100%', maxWidth: 880, paddingHorizontal: spacing.md, paddingBottom: spacing.xl },
  project: { minHeight: 44, justifyContent: 'flex-end', paddingBottom: spacing.xs },
  name: { color: colors.text, fontSize: 15, fontWeight: '700' },
  origin: { color: colors.textFaint, fontSize: 12.5, paddingTop: spacing.sm, paddingBottom: spacing.xs },
  row: { minHeight: 44, gap: 4, marginBottom: spacing.sm },
  elbow: { position: 'absolute', top: 0, height: 24, width: 12, borderStartWidth: 2, borderBottomWidth: 2, borderColor: colors.accent, borderBottomStartRadius: 7 },
  unlit: { opacity: 0.34 },
});
