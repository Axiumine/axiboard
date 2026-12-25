// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a name is in a line of code, as a whole word: the main process and the editor look for it the same way.

/** The index of the first `name` in `text` that is a word of its own; -1 when there is none. */
export function indexOfWord(text: string, name: string): number {
  for (const word of text.matchAll(/[\p{L}\p{N}_$]+/gu)) if (word[0] === name) return word.index;
  return -1;
}
