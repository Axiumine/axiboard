// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is on the map besides the cards: the arrows, who started each tree, and the names of the projects.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import type { Box } from '@/session-map/camera';
import { MAP_PALETTE } from '@/session-map/palette';
import { colors } from '@/theme';
import { curveOf } from '@axiboard/shared/session-map/export-svg';
import { ORIGIN_HEIGHT, ORIGIN_WIDTH, type PlacedLine, type PlacedOrigin, type PlacedProject } from '@axiboard/shared/session-map/layout';
import { counted, originName, originSentence } from '@axiboard/shared/session-map/words';

const COLORS = { session: MAP_PALETTE.started, question: MAP_PALETTE.asked, thing: MAP_PALETTE.made } as const;

/** The room an arrow takes. */
export const lineBox = ({ x1, y1, x2, y2 }: PlacedLine): Box => ({ x: Math.min(x1, x2) - 4, y: Math.min(y1, y2) - 6, width: Math.abs(x2 - x1) + 8, height: Math.abs(y2 - y1) + 12 });

/** Each arrow is a small drawing of its own, so that none is as large as the map. */
export function MapArrow({ line, isLit }: { line: PlacedLine; isLit: boolean }) {
  const { kind } = line.to.seen.node;
  const color = COLORS[kind];
  const { x, y, width, height } = lineBox(line);
  const { x2, y2 } = line;
  return (
    <View style={[styles.mark, { left: x, top: y, width, height }, !isLit && styles.unlit]} pointerEvents="none" aria-hidden>
      <Svg width={width} height={height} viewBox={`${x} ${y} ${width} ${height}`}>
        <Path d={curveOf({ ...line, x2: x2 - 3 })} fill="none" stroke={color} strokeWidth={1.8} strokeDasharray={kind === 'question' ? '5 4' : undefined} />
        <Path d={`M${x2 - 10} ${y2 - 4}L${x2 - 3} ${y2}L${x2 - 10} ${y2 + 4}z`} fill={color} />
      </Svg>
    </View>
  );
}

export function OriginPill({ origin: { root, y }, isLit }: { origin: PlacedOrigin; isLit: boolean }) {
  return (
    <View style={[styles.mark, styles.origin, { top: y }, root.isLost && styles.lost, !isLit && styles.unlit]} accessible accessibilityLabel={originSentence(root)}>
      <Text style={styles.originText} numberOfLines={1} maxFontSizeMultiplier={1}>
        {originName(root)}
      </Text>
    </View>
  );
}

export function ProjectTitle({ title: { project, y, sessions, isDimmed }, onMenu }: { title: PlacedProject; onMenu: (projectId: string) => void }) {
  const { id } = project;
  return (
    <Pressable onLongPress={id ? () => onMenu(id) : undefined} style={[styles.mark, styles.project, { top: y }, isDimmed && styles.unlit]} accessibilityRole="header" accessibilityLabel={`${project.name}, ${counted(sessions, 'session')}`} accessibilityHint={id ? 'Long press for the menu of the project' : undefined}>
      <Text style={styles.name} maxFontSizeMultiplier={1}>
        {project.name}
      </Text>
      <Text style={styles.count} maxFontSizeMultiplier={1}>
        {counted(sessions, 'session')}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  mark: { position: 'absolute' },
  unlit: { opacity: 0.25 },
  origin: { left: 0, width: ORIGIN_WIDTH, height: ORIGIN_HEIGHT, borderRadius: ORIGIN_HEIGHT / 2, justifyContent: 'center', paddingHorizontal: 12, backgroundColor: colors.raised },
  lost: { backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.textFaint },
  originText: { color: colors.textDim, fontSize: 12, fontWeight: '600' },
  project: { left: 0, flexDirection: 'row', alignItems: 'baseline', gap: 9, minHeight: 30 },
  name: { color: colors.text, fontSize: 15, fontWeight: '700' },
  count: { color: colors.textFaint, fontSize: 13 },
});
