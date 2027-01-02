// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { ON_COMPUTER } from '@/shell/words';

// How the phone shows a session's terminal before the user changes anything.

/**
 * "Fit to phone" starts off. The computer has one PTY per session: fitting
 * it to the phone also shrinks the terminal on the computer (and Claude's
 * status line cuts itself to the narrow width), so the phone opens the
 * terminal at the computer's size and scrolls sideways instead.
 */
export const FIT_BY_DEFAULT = false;

/**
 * The fewest rows "Fit to phone" asks the computer for: with fewer, what runs
 * there cannot draw itself. A view that shows less pans, on the newest ones.
 */
export const MIN_FIT_ROWS = 16;

/** The rows to ask for where `rows` can be seen. A computer's window or pane takes what it has, as its own terminals do. */
export const fitRows = (rows: number): number => (ON_COMPUTER ? rows : Math.max(rows, MIN_FIT_ROWS));

export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 22;
/** On a computer everything is drawn smaller (desktop/src/zoom.ts): 14 is 12 there. */
export const DEFAULT_FONT_SIZE = ON_COMPUTER ? 14 : 12;

/** The line shown while the terminal is fitted to the phone. */
export function fitNote(computerName: string | undefined): string {
  return `Also resizes the terminal on ${computerName || 'the computer'}`;
}

/** "100×36": a terminal's columns by rows, or nothing before the size is known. */
export function sizeLabel(cols: number, rows: number): string {
  return cols && rows ? `${cols}×${rows}` : '';
}
