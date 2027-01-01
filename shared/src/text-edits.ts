// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Places and edits of a text as a language server writes them: a line, and a column in UTF-16 units, as JavaScript counts.
//
// Shared: no DOM, no Node.

/** An LSP position: line and UTF-16 character, both from 0. */
export interface Position {
  line: number;
  character: number;
}
export interface Range {
  start: Position;
  end: Position;
}
export interface TextEdit {
  range: Range;
  newText: string;
}

/** Where each line of `text` starts. */
function lineStartsOf(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

/** The offset of an LSP position in `text` (a character past a line's end is its end). */
function offsetAt(text: string, lineStarts: number[], { line, character }: Position): number {
  if (line >= lineStarts.length) return text.length;
  // A position a server should not send (a negative line) still gives NaN.
  const start = Number(lineStarts[line]);
  let end = line + 1 < lineStarts.length ? Number(lineStarts[line + 1]) - 1 : text.length;
  if (end > start && text[end - 1] === '\r') end--;
  return Math.min(start + character, end);
}

/** The position of an offset of `text`. */
function positionAt(text: string, offset: number): Position {
  const before = text.slice(0, offset);
  const start = before.lastIndexOf('\n') + 1;
  let line = 0;
  for (let at = before.indexOf('\n'); at >= 0; at = before.indexOf('\n', at + 1)) line++;
  return { line, character: before.length - start };
}

/** `text` with the TextEdits applied (they must not overlap, as LSP says). */
function applyTextEdits(text: string, edits: readonly TextEdit[]): string {
  const lineStarts = lineStartsOf(text);
  const spans = edits.map((e) => ({ from: offsetAt(text, lineStarts, e.range.start), to: offsetAt(text, lineStarts, e.range.end), insert: e.newText })).sort((a, b) => b.from - a.from || b.to - a.to);
  let out = text;
  for (const span of spans) out = out.slice(0, span.from) + span.insert + out.slice(span.to);
  return out;
}

/** The smallest change from `current` to `next`: the part between their common start and end; null when they are equal. */
function minimalChange(current: string, next: string): { from: number; to: number; insert: string } | null {
  let start = 0;
  const max = Math.min(current.length, next.length);
  while (start < max && current.charCodeAt(start) === next.charCodeAt(start)) start++;
  let endCurrent = current.length;
  let endNext = next.length;
  while (endCurrent > start && endNext > start && current.charCodeAt(endCurrent - 1) === next.charCodeAt(endNext - 1)) {
    endCurrent--;
    endNext--;
  }
  if (start === endCurrent && start === endNext) return null;
  return { from: start, to: endCurrent, insert: next.slice(start, endNext) };
}

export { lineStartsOf, offsetAt, positionAt, applyTextEdits, minimalChange };
