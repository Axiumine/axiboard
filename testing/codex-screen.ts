// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Codex's screen as a terminal's buffer: its prompt, or a menu in its place.
import { vi } from 'vitest';

export const MENU = ['  Update available! 0.172.0 -> 0.177.4', '', '› 1. Update now', '  2. Skip'];
export const PROMPT = ['› Write tests for @filename', '', '  gpt-5 · ~/shop'];

/** A terminal with these rows on its screen; `›` is inverse in a menu, as Codex draws the row chosen. */
export function codexScreen(rows: string[], inMenu = false) {
  const cell = (char: string) => ({
    getWidth: () => 1,
    getChars: () => char,
    isDim: () => false,
    isBold: () => char === '›',
    isInverse: () => inMenu && char === '›',
    isFgDefault: () => true,
    getFgColor: () => 0,
  });
  return { focus: vi.fn(), cols: 80, rows: rows.length, buffer: { active: { baseY: 0, getLine: (y: number) => ({ length: rows[y]?.length ?? 0, getCell: (x: number) => cell(rows[y]?.[x] ?? ' ') }) } } };
}
