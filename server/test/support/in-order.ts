// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';

/** Each of `words` is in `text`, after the one before it. */
export function assertInOrder(text: string, ...words: readonly string[]): void {
  let from = 0;
  for (const word of words) {
    const at = text.indexOf(word, from);
    assert.notEqual(at, -1, `no “${word}” from character ${from} of:\n${text}`);
    from = at + word.length;
  }
}
