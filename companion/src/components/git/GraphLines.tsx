// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Svg, { Circle, Path } from 'react-native-svg';

import { laneColour, LANE_WIDTH, ROW_HEIGHT, type GraphRow } from '@/git/graph';
import { colors } from '@/theme';

type GraphLinesProps = {
  row: GraphRow;
  /** How many lanes the graph has. */
  lanes: number;
  palette: string[];
  isHead?: boolean;
  /** Not a commit: a stash, or what is not committed. */
  special?: boolean;
  /** Of the row; the graph is laid out for ROW_HEIGHT, and its lines are drawn longer in a higher one. */
  height?: number;
};

/** What the graph draws in a row: its node, and the part of every line that crosses it. */
export function GraphLines({ row, lanes, palette, isHead = false, special = false, height = ROW_HEIGHT }: GraphLinesProps) {
  const colour = (index: number) => laneColour(palette, index);
  const { node, segments } = row;
  return (
    <Svg width={Math.max(lanes, 1) * LANE_WIDTH} height={height}>
      {segments.map((segment, i) => <Path key={i} d={segment.d} transform={height === ROW_HEIGHT ? undefined : `scale(1 ${height / ROW_HEIGHT})`} stroke={colour(segment.colorIndex)} strokeWidth={2} fill="none" />)}
      <Circle
        cx={node.x} cy={height / 2} r={isHead ? 5 : 4}
        fill={special ? colors.background : colour(node.colorIndex)}
        stroke={colour(node.colorIndex)} strokeWidth={special || isHead ? 2 : 0}
      />
    </Svg>
  );
}
