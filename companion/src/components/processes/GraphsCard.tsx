// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { freeable, noGraphsText } from '@/processes/graphs';
import type { Card } from '@/processes/page';
import type { CodeGraphs } from '@/processes/useCodeGraphs';
import { bytesOf, countOf, graphTitle, groupGraphs, indexedTwice, type Graph, type GraphGroup, type GraphState } from '@axiboard/shared/graph-groups';
import { colors, spacing } from '@/theme';
import { Button, CardHead, percent } from './parts';

const PARTS: { state: GraphState; label: string; color: string }[] = [
  { state: 'project', label: 'In your projects', color: colors.accent },
  { state: 'loose', label: 'Not in a project', color: colors.textDim },
  { state: 'gone', label: 'Folder gone', color: colors.attention },
];

type Format = (bytes: number) => string;

/**
 * The code graphs of codebase-memory-mcp on the computer, as on the desktop:
 * how much they take and whose they are, the button that frees the ones
 * nothing uses, then what to review and each project's, which open on their
 * graphs: each can be deleted, or indexed again.
 */
export function GraphsCard({ graphs, format, full, onFill }: { graphs: CodeGraphs; format: Format; full: boolean; onFill: (card: Card) => void }) {
  const all = graphs.usage?.graphs ?? [];
  return (
    <>
      <View style={styles.card}>
        <CardHead card="graphs" full={full} onFill={onFill} />
        {all.length ? (
          <>
            <Text style={styles.value}>{format(bytesOf(all))}</Text>
            <Text style={styles.key}>{`${countOf(all.length)} of codebase-memory-mcp, for every agent on the computer`}</Text>
            <Split graphs={all} format={format} />
            <FreeButton all={all} graphs={graphs} format={format} />
          </>
        ) : (
          <Text style={styles.hint}>{graphs.error && !graphs.usage ? `Could not read the code graphs: ${graphs.error.message}` : noGraphsText(graphs.usage)}</Text>
        )}
      </View>
      {all.length ? <GraphList all={all} graphs={graphs} format={format} /> : null}
    </>
  );
}

/** One bar split by whose the graphs are, with its legend. */
function Split({ graphs, format }: { graphs: Graph[]; format: Format }) {
  const { bytes } = groupGraphs(graphs);
  const parts = PARTS.map((part) => ({ ...part, bytes: bytes[part.state], count: graphs.filter((graph) => graph.state === part.state).length })).filter((part) => part.count);
  return (
    <>
      <View style={styles.split} accessible accessibilityRole="image" accessibilityLabel={parts.map((part) => `${part.label} ${format(part.bytes)}`).join(', ')}>
        {parts.map((part) => (
          <View key={part.state} style={[styles.part, { flexGrow: part.bytes, backgroundColor: part.color }]} />
        ))}
      </View>
      {parts.map((part) => (
        <View key={part.state} style={styles.legendRow}>
          <View style={[styles.dot, { backgroundColor: part.color }]} />
          <Text style={styles.legendName} numberOfLines={1}>
            {part.label}
            <Text style={styles.note}>{`  ${countOf(part.count)}`}</Text>
          </Text>
          <Text style={styles.number}>{format(part.bytes)}</Text>
        </View>
      ))}
    </>
  );
}

function FreeButton({ all, graphs, format }: { all: Graph[]; graphs: CodeGraphs; format: Format }) {
  const gone = freeable(all);
  if (!gone.length) return <Text style={styles.hint}>Nothing to clean up</Text>;
  const busy = gone.some((graph) => graphs.deleting.has(graph.name));
  return (
    <View style={styles.free}>
      <Button label={busy ? 'Deleting…' : `Free ${format(bytesOf(gone))}…`} stop disabled={busy} onPress={() => graphs.remove(gone, 'gone', format)} />
    </View>
  );
}

function GraphList({ all, graphs, format }: { all: Graph[]; graphs: CodeGraphs; format: Format }) {
  const { review, projects } = groupGraphs(all);
  const twice = indexedTwice(all);
  const most = Math.max(1, ...projects.map((group) => group.bytes));
  return (
    <>
      {review.length ? (
        <Text style={styles.section} accessibilityRole="header">
          To review
        </Text>
      ) : null}
      {review.map((group) => (
        <GroupRow key={group.key} group={group} share={null} twice={twice} graphs={graphs} format={format} />
      ))}
      {projects.length ? (
        <Text style={styles.section} accessibilityRole="header">
          Projects
        </Text>
      ) : null}
      {projects.map((group) => (
        <GroupRow key={group.key} group={group} share={group.bytes / most} twice={twice} graphs={graphs} format={format} />
      ))}
    </>
  );
}

function GroupRow({
  group,
  share,
  twice,
  graphs,
  format,
}: {
  group: GraphGroup;
  /** Against the largest project; null for the ones to review. */
  share: number | null;
  twice: ReadonlySet<string>;
  graphs: CodeGraphs;
  format: Format;
}) {
  const open = graphs.open.has(group.key);
  const busy = group.graphs.some((graph) => graphs.deleting.has(graph.name));
  return (
    <View style={styles.row}>
      <Pressable onPress={() => graphs.toggle(group.key)} style={({ pressed }) => [styles.rowTop, pressed && styles.pressed]} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${group.title}, ${format(group.bytes)}, ${countOf(group.graphs.length)}`}>
        <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textFaint} />
        <View style={styles.flex}>
          <Text style={styles.title} numberOfLines={1}>
            {group.title}
          </Text>
          <Text style={styles.sub} numberOfLines={open ? undefined : 1}>
            {group.note}
          </Text>
        </View>
        <View style={styles.sizes}>
          <Text style={styles.size}>{format(group.bytes)}</Text>
          <Text style={styles.note}>{countOf(group.graphs.length)}</Text>
        </View>
      </Pressable>
      {share === null ? null : (
        <View style={styles.bar}>
          <View style={[styles.barFill, { width: percent(share) }]} />
        </View>
      )}
      {open ? (
        <View style={styles.kids}>
          {group.graphs.map((graph) => (
            <GraphRow key={graph.name} graph={graph} twice={twice.has(graph.path)} graphs={graphs} format={format} />
          ))}
        </View>
      ) : null}
      {share === null ? (
        <View style={styles.actions}>
          <Button label={busy ? 'Deleting…' : 'Delete all…'} spoken={`Delete all: ${group.title}`} stop small disabled={busy} onPress={() => graphs.remove(group.graphs, group.state, format)} />
        </View>
      ) : null}
    </View>
  );
}

function GraphRow({ graph, twice, graphs, format }: { graph: Graph; twice: boolean; graphs: CodeGraphs; format: Format }) {
  const title = graphTitle(graph);
  const indexing = graphs.indexing.has(graph.name);
  const deleting = graphs.deleting.has(graph.name);
  return (
    <View style={styles.graph}>
      <View style={styles.graphTop}>
        <Text style={styles.graphName} numberOfLines={1}>
          {title}
          {twice ? <Text style={styles.twice}>{'  indexed twice'}</Text> : null}
        </Text>
        <Text style={styles.number}>{format(graph.bytes)}</Text>
      </View>
      <Text style={styles.path} numberOfLines={2} selectable>
        {graph.path}
      </Text>
      <View style={styles.actions}>
        {graph.folder ? (
          <Button
            label={indexing ? 'Indexing…' : 'Re-index'}
            spoken={`Re-index ${title}`}
            small
            disabled={indexing || deleting}
            onPress={() => {
              void graphs.reindex(graph);
            }}
          />
        ) : null}
        <Button label={deleting ? 'Deleting…' : 'Delete'} spoken={`Delete ${title}`} small stop disabled={indexing || deleting} onPress={() => graphs.remove([graph], graph.state, format)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  card: { backgroundColor: colors.surface, borderRadius: 12, padding: spacing.md, gap: 4 },
  value: { color: colors.text, fontSize: 26, fontWeight: '700' },
  key: { color: colors.textFaint, fontSize: 11.5 },
  hint: { color: colors.textDim, fontSize: 12, marginTop: 4 },
  split: { flexDirection: 'row', gap: 2, height: 12, marginTop: spacing.sm, marginBottom: 6, borderRadius: 4, overflow: 'hidden' },
  part: { flexBasis: 0, minWidth: 4 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 3 },
  dot: { width: 8, height: 8, borderRadius: 2 },
  legendName: { flex: 1, minWidth: 0, color: colors.text, fontSize: 12.5 },
  note: { color: colors.textFaint, fontSize: 11 },
  number: { color: colors.text, fontSize: 12.5, fontVariant: ['tabular-nums'] },
  free: { flexDirection: 'row', marginTop: spacing.sm },
  section: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: spacing.md, paddingHorizontal: 2 },

  row: { backgroundColor: colors.surface, borderRadius: 12, padding: spacing.md, gap: 8 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  sub: { color: colors.textFaint, fontSize: 12, marginTop: 1 },
  sizes: { alignItems: 'flex-end' },
  size: { color: colors.text, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  bar: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.05)', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 2, backgroundColor: colors.accent },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },

  kids: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.sm, gap: spacing.md },
  graph: { gap: 3 },
  graphTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  graphName: { flex: 1, minWidth: 0, color: colors.text, fontSize: 13.5, fontWeight: '600' },
  twice: { color: colors.attention, fontSize: 11, fontWeight: '500' },
  path: { color: colors.textFaint, fontSize: 11 },
});
