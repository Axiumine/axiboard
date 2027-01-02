// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// print-colors.ts — the colours of a board that is drawn with no theme, as on paper: dark words on a white ground.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { SvgColors } from './export-svg';

const INK = '#1f2030';
const FILLS: Readonly<Record<string, string>> = { yellow: '#f6e7b4', orange: '#f7d8b8', red: '#f6c9cd', pink: '#f1cbe3', purple: '#dbd7f6', blue: '#cbe1f2', green: '#cae7d8', gray: '#e2e2e9', ink: INK, paper: '#ffffff', none: 'none' };
const LINES: Readonly<Record<string, string>> = { yellow: '#9a7a1c', orange: '#a8601f', red: '#b03f4d', pink: '#a24680', purple: '#6257b8', blue: '#2b6ea6', green: '#2c7f56', gray: '#77778f', ink: INK, paper: '#ffffff', none: 'none' };

/** A colour of one's own is the same on paper. */
const PRINT_COLORS: SvgColors = {
  fill: (color) => FILLS[color] ?? color,
  line: (color) => LINES[color] ?? color,
  ground: '#ffffff',
  ink: INK,
  faint: '#8a8aa0',
  block: '#f4f4f8',
  veil: '#fafafc',
};

export { PRINT_COLORS };
