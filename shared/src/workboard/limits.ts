// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// limits.ts — how much a board holds: enough for anyone who draws, and little enough for every app to show it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

const LIMITS = {
  boards: 100,
  elements: 5000,
  /** From here on the board says that it is getting large. */
  many: 2000,
  /** The changes of one batch. */
  ops: 200,
  /** The characters and the paragraphs of a text. */
  text: 20_000,
  paragraphs: 400,
  /** The numbers of a stroke (three a point), and the strokes of one element. */
  strokeNumbers: 6000,
  strokes: 500,
  /** How far from the middle anything can be, and how long a side. */
  reach: 1_000_000,
  side: 20_000,
  smallest: 8,
  /** What an element holds, as JSON. */
  bytes: 400_000,
  /** How many elements can be taken away with no question, by an agent, in some minutes. */
  freeDeletes: 20,
  imageBytes: 20 * 1024 * 1024,
} as const;

/** How long what was taken away can be had back. */
const KEPT_DAYS = 30;

export { KEPT_DAYS, LIMITS };
