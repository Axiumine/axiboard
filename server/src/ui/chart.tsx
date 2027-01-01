// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A column chart of block characters.
import type { ReactNode } from 'react';
import { useTheme } from './theme';
import { colorOf, type Tone } from './tone';

/** The blocks that fill a character from below, at the place of their eighths. */
const UP = ' ▁▂▃▄▅▆▇█';

/**
 * The rows of a column chart, the top one first: one column for each value, the tallest one `height` rows high. `gap`
 * parts the columns; none where the room is narrow.
 */
export function columnRows(values: readonly number[], height: number, cell = 2, gap = ' '): string[] {
  const top = Math.max(1, ...values);
  const eighths = values.map((value) => (value > 0 ? Math.max(1, Math.round((value / top) * height * 8)) : 0));
  return Array.from({ length: height }, (_, row) => {
    const under = (height - 1 - row) * 8;
    return eighths.map((units) => UP.charAt(Math.max(0, Math.min(8, units - under))).repeat(cell)).join(gap);
  });
}

export interface ChartProps {
  readonly values: readonly number[];
  readonly height: number;
  /** Under the chart: what it shows, in words. */
  readonly caption: string;
  readonly tone?: Tone | undefined;
}

export function Chart({ values, height, caption, tone = 'accent' }: ChartProps): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexShrink={0}>
      <text flexShrink={0} fg={colorOf(theme, tone)}>
        {columnRows(values, height).join('\n')}
      </text>
      <text flexShrink={0} fg={theme.muted}>
        {caption}
      </text>
    </box>
  );
}
