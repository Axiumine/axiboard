// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// colors.ts — a colour of the board as the sheet says it (legacy/workboard-board.css).
import { COLORS } from '../../../../../../shared/src/workboard/colors';

const PLAIN: Readonly<Record<string, string>> = { none: 'transparent', ink: 'var(--wb-ink)', paper: 'var(--wb-ground)' };

function shade(prefix: 'fill' | 'line', color: string): string {
  return COLORS.some((name) => name === color) ? `var(--wb-${prefix}-${color})` : (PLAIN[color] ?? color);
}

export const fillColor = (color: string): string => shade('fill', color);
export const lineColor = (color: string): string => shade('line', color);
