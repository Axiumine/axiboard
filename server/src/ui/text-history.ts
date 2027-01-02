// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// OpenTUI keeps two steps of history for what is typed or pasted over a selection: the removal, then the text. Undo and
// redo take the two as one, as the desktop's editor does.
import type { TextareaRenderable } from '@opentui/core';

/** A text before a selection of it was written over, with the selection gone, and after. */
interface Replaced {
  readonly before: string;
  readonly between: string;
  readonly after: string;
}

const MOST = 100;

const replaced = new WeakMap<TextareaRenderable, readonly Replaced[]>();

/** Writes into the field with `insert`, remembering what it wrote over. */
export function writeOver(area: TextareaRenderable, insert: () => void): void {
  const selection = area.getSelection();
  if (!selection) {
    insert();
    return;
  }
  const before = area.plainText;
  const at = (cell: number): number => area.editBuffer.cellOffsetToStringIndex(cell);
  const between = before.slice(0, at(selection.start)) + before.slice(at(selection.end));
  insert();
  // Still selected: nothing was written, as with a pasted line break in a field of one line.
  if (area.hasSelection() || area.plainText === between) return;
  replaced.set(area, [...(replaced.get(area) ?? []), { before, between, after: area.plainText }].slice(-MOST));
}

/** Runs `step`, an undo from `after` or a redo from `before`, and once more when it stopped halfway through. */
export function wholeStep(area: TextareaRenderable, from: 'before' | 'after', step: () => boolean): boolean {
  const was = area.plainText;
  const done = step();
  const halfway = replaced.get(area)?.some((one) => one[from] === was && one.between === area.plainText);
  return halfway ? step() : done;
}
