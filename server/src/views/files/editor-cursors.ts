// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Several cursors and selections that write at once, as the desktop editor has them: the occurrences of a word, the ends
// of the selected lines, the line above or below. The textarea has one cursor, so these are kept here.
import { offsetOf, positionOf, selectedSpan, wordAt } from './editor-lines';
import type { Doc } from './editor-doc';

export interface Range {
  readonly from: number;
  readonly to: number;
}

export interface Many {
  readonly text: string;
  readonly ranges: readonly Range[];
}

/** In the order of the text, one where two start at the same place. */
const ordered = (ranges: readonly Range[]): Range[] => ranges.toSorted((a, b) => a.from - b.from || a.to - b.to).filter((range, at, sorted) => range.from !== sorted[at - 1]?.from);

function occurrencesOf(text: string, word: string): Range[] {
  const found: Range[] = [];
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) found.push({ from: at, to: at + word.length });
  return found;
}

/** What is selected, or the word at the cursor; null when there is neither. */
const meant = (doc: Doc): Range | null => (doc.from === doc.to ? wordAt(doc.text, doc.from) : { from: doc.from, to: doc.to });

/** Every occurrence of the selection, or of the word at the cursor. */
export function allOccurrences(doc: Doc): readonly Range[] {
  const range = meant(doc);
  return range ? occurrencesOf(doc.text, doc.text.slice(range.from, range.to)) : [];
}

/** One more: first the word is selected, then each press takes the next occurrence, around the end. */
export function nextOccurrence(doc: Doc, ranges: readonly Range[]): readonly Range[] {
  // Nothing selected yet: the word alone.
  if (!ranges.length && doc.from === doc.to) return [wordAt(doc.text, doc.from)].filter((word) => word !== null);
  const [first = { from: doc.from, to: doc.to }] = ranges;
  const chosen = ranges.length ? ranges : [first];
  const all = occurrencesOf(doc.text, doc.text.slice(first.from, first.to));
  const taken = new Set(chosen.map((range) => range.from));
  const last = Math.max(...taken);
  const next = all.find((one) => one.from > last) ?? all.find((one) => !taken.has(one.from));
  return next ? ordered([...chosen, next]) : chosen;
}

/** A cursor at the end of every selected line. */
export function lineEnds(doc: Doc): readonly Range[] {
  const lines = doc.text.split('\n');
  const { first, last } = selectedSpan(doc);
  return lines.slice(first, last + 1).map((line, at) => {
    const end = offsetOf(lines, first + at, line.length);
    return { from: end, to: end };
  });
}

/** One cursor more on the line above the first, or below the last, in the same column. */
export function addCursor(doc: Doc, ranges: readonly Range[], direction: 1 | -1): readonly Range[] {
  const base = ranges.length ? ranges : [{ from: doc.from, to: doc.from }];
  // There may be as many as the file has words: too many to spread into one call.
  const outermost = base.map((range) => range.from).reduce((found, from) => (direction < 0 ? Math.min(found, from) : Math.max(found, from)), direction < 0 ? doc.text.length : 0);
  const { line, column } = positionOf(doc.text, outermost);
  const lines = doc.text.split('\n');
  const target = line + direction;
  if (target < 0 || target >= lines.length) return base;
  const at = offsetOf(lines, target, column);
  return ordered([...base, { from: at, to: at }]);
}

/** Each range replaced by `put`, its cursor after it. `cut` says what a range takes away. */
function rewrite({ text, ranges }: Many, put: string, cut: (range: Range) => Range): Many {
  let out = '';
  let end = 0;
  const next: Range[] = [];
  for (const range of ranges) {
    const taken = cut(range);
    const from = Math.max(end, taken.from);
    out += text.slice(end, from) + put;
    end = Math.max(from, taken.to);
    next.push({ from: out.length, to: out.length });
  }
  return { text: out + text.slice(end), ranges: ordered(next) };
}

export const typeAll = (many: Many, put: string): Many => rewrite(many, put, (range) => range);

const LOW = /[\uDC00-\uDFFF]/;
const HIGH = /[\uD800-\uDBFF]/;

/** Backspace (-1) or delete (1) at each cursor; a selection goes whole. A pair of one character goes as one. */
export function eraseAll(many: Many, direction: 1 | -1): Many {
  const { text } = many;
  const width = (at: number, half: RegExp): number => (half.test(text.charAt(at)) ? 2 : 1);
  return rewrite(many, '', (range) => {
    if (range.from !== range.to) return range;
    if (direction < 0) return { from: Math.max(0, range.from - width(range.from - 1, LOW)), to: range.to };
    return { from: range.from, to: Math.min(text.length, range.to + width(range.to, HIGH)) };
  });
}

/** Every cursor a step left or right, or to its line's start or end; a selection becomes a cursor at that side. */
export function moveAll({ text, ranges }: Many, to: 'left' | 'right' | 'home' | 'end'): Many {
  const lines = text.split('\n');
  const target = ({ from, to: end }: Range): number => {
    if (to === 'left') return from === end ? Math.max(0, from - 1) : from;
    if (to === 'right') return from === end ? Math.min(text.length, end + 1) : end;
    const { line } = positionOf(text, end);
    return offsetOf(lines, line, to === 'home' ? 0 : text.length);
  };
  return {
    text,
    ranges: ordered(
      ranges.map((range) => {
        const at = target(range);
        return { from: at, to: at };
      }),
    ),
  };
}
