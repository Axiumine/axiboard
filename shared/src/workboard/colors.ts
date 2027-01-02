// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// colors.ts — the colours of a board by name, which each theme draws in its own way; a colour of one's own is #rrggbb.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Check } from './fields';

const COLORS = ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'green', 'gray'] as const;
/** `ink` is the colour of the text, `paper` that of the board, `none` no colour at all. */
const PLAIN = ['ink', 'paper', 'none'] as const;

const OWN = /^#[0-9a-f]{6}$/i;
const isColor = (value: unknown): value is string => typeof value === 'string' && (OWN.test(value) || [...COLORS, ...PLAIN].some((name) => name === value));

const color: Check = (value, at) => (isColor(value) ? null : `${at} must be one of: ${[...COLORS, ...PLAIN].join(', ')}, or #rrggbb`);

export { COLORS, PLAIN, color, isColor };
