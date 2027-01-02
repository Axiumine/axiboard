// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Text as SvgText } from 'react-native-svg';

import { KButton, KCard, KEmpty, KError, KLoading, kstyles, KSeg } from '@/components/knowledge/parts';
import { openSymbol } from '@/components/knowledge/views';
import { edges, edgesQuery, layout } from '@/knowledge/code-map';
import { hubs, HUBS_QUERY, type Hub } from '@axiboard/shared/knowledge-hubs';
import { useKnowledgeQuery } from '@/knowledge/queries';
import { queryTable } from '@axiboard/shared/knowledge-model';
import { colors, spacing } from '@/theme';

const SIZE = 1000;
const HUES = ['#8088ff', '#4ec9b0', '#e2a33a', '#e06c9f', '#6cb6ff', '#9ccc65', '#c792ea', '#ff8a65'];
const ZOOMS = [
  { key: '0.4', label: 'Whole' },
  { key: '0.8', label: 'Near' },
  { key: '1.4', label: 'Close' },
] as const;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || '';
const folderOf = (file: string) => file.split('/').slice(0, -1).slice(0, 2).join('/');

/**
 * The map of a folder's code graph, as far as a device can have the desktop's
 * Lens without its page (knowledge/lens.tsx has that): this is drawn here from
 * the answers of the same graph, and works while the Lens is off.
 */
export default function KnowledgeMapScreen() {
  const params = useLocalSearchParams<{ projectId: string; folder: string }>();
  const projectId = one(params.projectId);
  const folder = one(params.folder);
  const top = useKnowledgeQuery(projectId, folder, 'query_graph', { query: HUBS_QUERY, graph: 'code', max_rows: 200 });
  const nodes: Hub[] = useMemo(() => (top.data ? hubs(queryTable(top.data).rows) : []), [top.data]);
  const calls = useKnowledgeQuery(projectId, folder, 'query_graph', { query: edgesQuery(nodes), graph: 'code', max_rows: 500 }, nodes.length > 0);
  const links = useMemo(() => (calls.data ? edges(nodes, queryTable(calls.data).rows) : []), [nodes, calls.data]);
  const placed = useMemo(() => layout(nodes, links, SIZE), [nodes, links]);
  const [picked, setPicked] = useState<number | null>(null);
  const [zoom, setZoom] = useState<(typeof ZOOMS)[number]['key']>('0.8');

  const folders = [...new Set(nodes.map((n) => folderOf(n.file)))];
  const hue = (file: string) => HUES[folders.indexOf(folderOf(file)) % HUES.length];
  const near = new Set(links.flatMap((l) => (l.from === picked ? [l.to] : l.to === picked ? [l.from] : [])));
  const node = picked === null ? null : placed[picked];
  const side = SIZE * Number(zoom);
  const error = top.error ?? calls.error;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'Code map' }} />
      <View style={[kstyles.bar, styles.bar]}>
        <KSeg label="Zoom" value={zoom} onChange={setZoom} options={ZOOMS} />
        <Text style={kstyles.help}>The {nodes.length} most called functions. Tap one.</Text>
      </View>
      <KError error={error} />
      {top.isLoading ? <KLoading text="Reading the graph…" /> : null}
      {top.data && !nodes.length ? <KEmpty>The graph of this folder has no calls to draw.</KEmpty> : null}
      <ScrollView style={styles.flex}>
        <ScrollView horizontal>
          {nodes.length ? (
            <Svg width={side} height={side} viewBox={`0 0 ${SIZE} ${SIZE}`}>
              {links.map((l, i) => {
                const on = l.from === picked || l.to === picked;
                return <Line key={i} x1={placed[l.from].x} y1={placed[l.from].y} x2={placed[l.to].x} y2={placed[l.to].y} stroke={on ? colors.accent : 'rgba(160,166,255,0.25)'} strokeWidth={on ? 2 : 1} />;
              })}
              {placed.map((n, i) => {
                const lit = picked === null || i === picked || near.has(i);
                return (
                  <G key={n.qn} onPress={() => setPicked(i)} opacity={lit ? 1 : 0.35} accessibilityLabel={`${n.name}, ${n.calls} callers`}>
                    <Circle cx={n.x} cy={n.y} r={6 + Math.min(16, Math.sqrt(n.calls))} fill={hue(n.file)} stroke={i === picked ? colors.text : 'none'} strokeWidth={2} />
                    <SvgText x={n.x} y={n.y + 34} fill={colors.text} fontSize={14} textAnchor="middle">
                      {n.name.length > 22 ? `${n.name.slice(0, 21)}…` : n.name}
                    </SvgText>
                  </G>
                );
              })}
            </Svg>
          ) : null}
        </ScrollView>
      </ScrollView>
      {node ? (
        <View style={styles.picked}>
          <KCard title={node.name} meta={`${node.calls} callers`} right={<KButton label="Open" onPress={() => openSymbol(projectId, folder, node.qn)} />}>
            <Text style={[kstyles.help, styles.file]}>{node.file}</Text>
          </KCard>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  bar: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  picked: { padding: spacing.md },
  file: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
});
