// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of one line, such as the status bar's: all of them where there is room, else their shorter words, then those
// that matter most.
import type { Tone } from './tone';

export interface Part {
  readonly id: string;
  readonly text: string;
  /** Said where the whole text does not fit. */
  readonly short?: string | undefined;
  /** The higher, the longer it stays. */
  readonly keep: number;
  readonly tone?: Tone | undefined;
}

const lengthOf = (text: string): number => Array.from(text).length;

/** The columns the parts take on one line. */
export const lineWidth = (parts: readonly Part[], gap = 3): number => parts.reduce((sum, part) => sum + lengthOf(part.text), 0) + gap * Math.max(0, parts.length - 1);

/** The parts that fit `room` columns with `gap` columns between two, in their order. */
export function fitParts<T extends Part>(parts: readonly T[], room: number, gap = 3): T[] {
  let shown = [...parts];
  const leastFirst = [...parts].sort((a, b) => a.keep - b.keep);
  for (const { id, short } of leastFirst) {
    if (lineWidth(shown, gap) <= room) return shown;
    if (short !== undefined) shown = shown.map((one) => (one.id === id ? { ...one, text: short } : one));
  }
  for (const { id } of leastFirst) {
    if (lineWidth(shown, gap) <= room) break;
    shown = shown.filter((one) => one.id !== id);
  }
  return shown;
}
