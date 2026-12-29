// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A bar of block characters, for a share of a whole.
import type { ReactNode } from 'react';
import { useTheme } from './theme';
import { colorOf, type Tone } from './tone';

/** The blocks that fill a part of a character, at the place of their eighths. */
const LEFT = ' ▏▎▍▌▋▊▉';

/** A bar `width` characters long, filled for `share` of it (0 to 1), in eighths of a character. */
export function barText(share: number | undefined, width: number): string {
  const eighths = Math.round(Math.max(0, Math.min(1, share || 0)) * width * 8);
  const rest = eighths % 8;
  const filled = '█'.repeat(Math.floor(eighths / 8)) + (rest ? LEFT.charAt(rest) : '');
  return filled + '░'.repeat(Math.max(0, width - filled.length));
}

export interface BarProps {
  readonly share: number;
  readonly width: number;
  /** After the bar, such as '42%': a share is never told by the bar alone. */
  readonly text: string;
  readonly tone?: Tone | undefined;
}

export function Bar({ share, width, text, tone }: BarProps): ReactNode {
  const theme = useTheme();
  return <text flexShrink={0} fg={colorOf(theme, tone)}>{`${barText(share, width)} ${text}`}</text>;
}
