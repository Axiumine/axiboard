// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Svg, { Path, Rect } from 'react-native-svg';

import { colors } from '@/theme';
import type { ComputerPart } from '@/usage/header-figures';
import { CLI_MARKS } from '@axiboard/shared/cli-marks';

// The small icons beside the figures under a page's title.

/** Lucide's cpu, memory-stick and hard-drive, 24 × 24, stroked. */
const PARTS: Readonly<Record<ComputerPart, string>> = {
  cpu: 'M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2',
  ram: 'M6 19v-3M10 19v-3M14 19v-3M18 19v-3M8 11V9M16 11V9M12 11V9M2 15h20M2 7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v1.1a2 2 0 0 0 0 3.837V17a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-5.1a2 2 0 0 0 0-3.837Z',
  disk: 'M22 12H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11zM6 16h.01M10 16h.01',
};

export function PartIcon({ part, size }: { part: ComputerPart; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={colors.textDim} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {part === 'cpu' ? <Rect x={4} y={4} width={16} height={16} rx={2} /> : null}
      {part === 'cpu' ? <Rect x={9} y={9} width={6} height={6} rx={1} /> : null}
      <Path d={PARTS[part]} />
    </Svg>
  );
}

/** Claude's mark in its colour, and OpenAI's, for Codex, in the text's or in `color`. */
export function CliMark({ cli, size, color = colors.text }: { cli: keyof typeof CLI_MARKS; size: number; color?: string }) {
  const { box, color: own, path } = CLI_MARKS[cli];
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${box} ${box}`}>
      <Path d={path} fill={own ?? color} />
    </Svg>
  );
}
