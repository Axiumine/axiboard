// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A textarea as a text with a selection, by positions in the string: it counts in columns of the screen instead. What a
// command answers is put back in one step, so that one undo takes it back.
import type { TextareaRenderable } from '@opentui/core';

export interface Doc {
  readonly text: string;
  /** The selection; `from` and `to` are the same at a bare cursor. */
  readonly from: number;
  readonly to: number;
}

export const cursorAt = (text: string, at: number): Doc => ({ text, from: at, to: at });

/** Runs on the textarea while there is one: a command may come after it went. */
export function withBox(box: TextareaRenderable | null, run: (box: TextareaRenderable) => void): void {
  if (box && !box.isDestroyed) run(box);
}

export const textIn = (box: TextareaRenderable | null): string => (box ? box.plainText : '');

export const selectedIn = (box: TextareaRenderable | null): string => (box ? box.getSelectedText() : '');

export function docOf(area: TextareaRenderable): Doc {
  const index = (cell: number): number => area.editBuffer.cellOffsetToStringIndex(cell);
  const selection = area.getSelection();
  if (!selection) return cursorAt(area.plainText, index(area.cursorOffset));
  return { text: area.plainText, from: index(selection.start), to: index(selection.end) };
}

export function applyDoc(area: TextareaRenderable, doc: Doc): void {
  if (doc.text !== area.plainText) area.replaceText(doc.text);
  const cell = (index: number): number => area.editBuffer.stringIndexToCellOffset(index);
  const end = cell(doc.to);
  area.clearSelection();
  area.cursorOffset = end;
  if (doc.from !== doc.to) area.setSelection(cell(doc.from), end);
}
