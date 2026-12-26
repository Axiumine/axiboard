// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Small helpers for the texts the Node Knowledge tab's service reads and writes (knowledge.ts).

/** A value as text, as a template writes it. */
export const textOf = (value: unknown): string => String(value);

/** The text without any of `chars` at its end. */
export function withoutTrailing(text: string, chars: string): string {
  let end = text.length;
  while (end > 0 && chars.includes(text.charAt(end - 1))) end -= 1;
  return text.slice(0, end);
}

/** The order sort() gives texts on its own. */
export const byCodeUnit = (a: string, b: string): number => Number(a > b) - Number(a < b);
