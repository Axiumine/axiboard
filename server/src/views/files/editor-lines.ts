// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop editor's commands on lines and case, on a text with a selection. Each answers the new text and selection,
// or null when there is nothing to change. Lines end in LF here: the file's own endings go back on when it is saved.
import { indentOf, leadingBlanks, leadingColumns, titleCase, withoutEndBlanks, type IndentationSetting } from '@axiboard/shared/editor-text';
import { cursorAt, type Doc } from './editor-doc';

/** The line and column of a position, from 0. */
export function positionOf(text: string, at: number): { line: number; column: number } {
  const before = text.slice(0, at);
  return { line: before.split('\n').length - 1, column: before.length - before.lastIndexOf('\n') - 1 };
}

/** The position of a column of a line that is there; past its end, its end. */
export function offsetOf(lines: readonly string[], line: number, column: number): number {
  const before = lines.slice(0, line).reduce((sum, one) => sum + one.length + 1, 0);
  return before + Math.min(column, lines.slice(line, line + 1).join('').length);
}

/** The first and last line the selection is on; one that ends at a line's start leaves that line out. */
export function selectedSpan({ text, from, to }: Doc): { first: number; last: number } {
  const first = positionOf(text, from).line;
  const end = positionOf(text, to);
  return { first, last: end.column === 0 && end.line > first ? end.line - 1 : end.line };
}

/** The lines a command over lines works on: the selected ones, or every one when nothing is selected. */
function spanOrAll(doc: Doc): { first: number; last: number } {
  return doc.from === doc.to ? { first: 0, last: doc.text.split('\n').length - 1 } : selectedSpan(doc);
}

interface Span {
  readonly first: number;
  readonly last: number;
}

/** The lines of a span replaced: selected lines stay selected, a bare cursor stays on its line and column. */
function replaceSpan(doc: Doc, { first, last }: Span, put: readonly string[]): Doc | null {
  const lines = doc.text.split('\n');
  const next = [...lines.slice(0, first), ...put, ...lines.slice(last + 1)];
  const text = next.join('\n');
  if (text === doc.text) return null;
  if (doc.from === doc.to) {
    const { line, column } = positionOf(doc.text, doc.from);
    return cursorAt(text, offsetOf(next, Math.max(0, Math.min(line, next.length - 1)), column));
  }
  const from = offsetOf(next, first, 0);
  return { text, from, to: from + put.join('\n').length };
}

function mapSpan(doc: Doc, span: Span, change: (lines: string[]) => string[]): Doc | null {
  return replaceSpan(doc, span, change(doc.text.split('\n').slice(span.first, span.last + 1)));
}

/** The column of the same place of a line once it changed at its start: what is after the change moves with it. */
function movedColumn(before: string, after: string, column: number): number {
  let same = 0;
  while (same < Math.min(before.length, after.length) && before.at(-1 - same) === after.at(-1 - same)) same += 1;
  return column >= before.length - same ? column + after.length - before.length : Math.min(column, after.length);
}

/** For a change within each line: a bare cursor stays with the text it was in, as after Tab on an empty line. */
function mapEach(doc: Doc, span: Span, change: (lines: string[]) => string[]): Doc | null {
  const next = mapSpan(doc, span, change);
  if (!next || doc.from !== doc.to) return next;
  const { line, column } = positionOf(doc.text, doc.from);
  const after = next.text.split('\n');
  return cursorAt(next.text, offsetOf(after, line, movedColumn(String(doc.text.split('\n')[line]), String(after[line]), column)));
}

const collator = new Intl.Collator();

export function sortLines(doc: Doc, descending: boolean): Doc | null {
  return mapSpan(doc, spanOrAll(doc), (lines) => {
    const sorted = lines.toSorted((a, b) => collator.compare(a, b));
    return descending ? sorted.toReversed() : sorted;
  });
}

export const deleteDuplicates = (doc: Doc): Doc | null => mapSpan(doc, spanOrAll(doc), (lines) => [...new Set(lines)]);

export const trimTrailing = (doc: Doc): Doc | null => mapEach(doc, spanOrAll(doc), (lines) => lines.map(withoutEndBlanks));

const joined = (text: string, next: string): string => {
  const head = withoutEndBlanks(text);
  const tail = next.slice(leadingBlanks(next).length);
  return head && tail ? `${head} ${tail}` : head + tail;
};

/** Each selected line with the next (with one line, it with the next): one space between, the indentation gone. */
export function joinLines(doc: Doc): Doc | null {
  const { first, last } = selectedSpan(doc);
  const end = last > first ? last : Math.min(first + 1, doc.text.split('\n').length - 1);
  return mapSpan(doc, { first, last: end }, (lines) => [lines.slice(1).reduce(joined, String(lines[0]))]);
}

const WORD = /[\p{L}\p{N}_]/u;

const wordChar = (text: string, at: number): boolean => WORD.test(text.charAt(at));

/** The word the position is in or beside. */
export function wordAt(text: string, at: number): { from: number; to: number } | null {
  let from = at;
  let to = at;
  while (from > 0 && wordChar(text, from - 1)) from -= 1;
  while (wordChar(text, to)) to += 1;
  return from === to ? null : { from, to };
}

type Case = 'upper' | 'lower' | 'title';

const CASES: Readonly<Record<Case, (text: string) => string>> = { upper: (text) => text.toLocaleUpperCase(), lower: (text) => text.toLocaleLowerCase(), title: titleCase };

/** The selection, or the word at the cursor, in another case; it stays selected. */
export function changeCase(doc: Doc, to: Case): Doc | null {
  const range = doc.from === doc.to ? wordAt(doc.text, doc.from) : doc;
  if (!range) return null;
  const was = doc.text.slice(range.from, range.to);
  const put = CASES[to](was);
  if (put === was) return null;
  const text = doc.text.slice(0, range.from) + put + doc.text.slice(range.to);
  return doc.from === doc.to ? cursorAt(text, doc.from) : { text, from: range.from, to: range.from + put.length };
}

const moved = (doc: Doc, text: string, by: number): Doc => ({ text, from: doc.from + by, to: doc.to + by });

/** The selected lines one line up or down. */
export function moveLines(doc: Doc, direction: 1 | -1): Doc | null {
  const lines = doc.text.split('\n');
  const { first, last } = selectedSpan(doc);
  const other = direction < 0 ? first - 1 : last + 1;
  if (other < 0 || other >= lines.length) return null;
  const passed = lines.slice(other, other + 1);
  const block = lines.slice(first, last + 1);
  const put = direction < 0 ? [...block, ...passed] : [...passed, ...block];
  const next = [...lines.slice(0, Math.min(first, other)), ...put, ...lines.slice(Math.max(last, other) + 1)];
  return moved(doc, next.join('\n'), direction * (passed.join('').length + 1));
}

/** The selected lines once more, below them or above; the selection is on the copy in that direction. */
export function copyLines(doc: Doc, direction: 1 | -1): Doc {
  const lines = doc.text.split('\n');
  const { first, last } = selectedSpan(doc);
  const block = lines.slice(first, last + 1);
  const next = [...lines.slice(0, last + 1), ...block, ...lines.slice(last + 1)];
  return moved(doc, next.join('\n'), direction > 0 ? block.join('\n').length + 1 : 0);
}

export function deleteLines(doc: Doc): Doc {
  const lines = doc.text.split('\n');
  const { first, last } = selectedSpan(doc);
  const next = [...lines.slice(0, first), ...lines.slice(last + 1)];
  return cursorAt(next.join('\n'), offsetOf(next, Math.max(0, Math.min(first, next.length - 1)), 0));
}

const isCommented = (token: string, line: string): boolean => line.slice(leadingBlanks(line).length).startsWith(token);

function uncommented(token: string, line: string): string {
  const lead = leadingBlanks(line);
  const rest = line.slice(lead.length + token.length);
  return lead + (rest.startsWith(' ') ? rest.slice(1) : rest);
}

/** Comments the selected lines with `token`, or takes it off them when every one that has text has it. */
export function toggleLineComment(doc: Doc, token: string): Doc | null {
  return mapEach(doc, selectedSpan(doc), (lines) => {
    const full = lines.filter((line) => line.trim());
    const meant = full.length ? full : lines;
    if (meant.every((line) => isCommented(token, line))) return lines.map((line) => (isCommented(token, line) ? uncommented(token, line) : line));
    const depth = meant.reduce((least, line) => Math.min(least, leadingBlanks(line).length), Number.POSITIVE_INFINITY);
    return lines.map((line) => (line.trim() || !full.length ? `${line.slice(0, depth)}${token} ${line.slice(depth)}` : line));
  });
}

/** The selection, or the line, inside the block comment, or out of it. */
export function toggleBlockComment(doc: Doc, [open, close]: readonly [string, string]): Doc {
  const lines = doc.text.split('\n');
  const { line } = positionOf(doc.text, doc.from);
  const own = lines.slice(line, line + 1).join('');
  const start = offsetOf(lines, line, leadingBlanks(own).length);
  const range = doc.from === doc.to ? { from: start, to: offsetOf(lines, line, own.length) } : doc;
  const inside = doc.text.slice(range.from, range.to);
  const isWrapped = inside.length >= open.length + close.length && inside.startsWith(open) && inside.endsWith(close);
  const put = isWrapped ? inside.slice(open.length, -close.length).trim() : `${open} ${inside} ${close}`;
  return { text: doc.text.slice(0, range.from) + put + doc.text.slice(range.to), from: range.from, to: range.from + put.length };
}

/** One step of indentation as text. */
const unitOf = ({ insertSpaces, size }: IndentationSetting): string => (insertSpaces ? ' '.repeat(size) : '\t');

export const indentLines = (doc: Doc, how: IndentationSetting): Doc | null => mapEach(doc, selectedSpan(doc), (lines) => lines.map((line) => unitOf(how) + line));

export function outdentLines(doc: Doc, how: IndentationSetting): Doc | null {
  const out = (line: string): string => {
    if (line.startsWith('\t')) return line.slice(1);
    return line.slice(Math.min(how.size, line.length - line.replace(/^ +/, '').length));
  };
  return mapEach(doc, selectedSpan(doc), (lines) => lines.map(out));
}

/** Every line's indentation written with tabs, or with spaces. */
export function convertIndentation(doc: Doc, to: IndentationSetting): Doc | null {
  const all = { first: 0, last: doc.text.split('\n').length - 1 };
  return mapEach(doc, all, (lines) => lines.map((line) => indentOf(leadingColumns(leadingBlanks(line), to.size), to) + line.slice(leadingBlanks(line).length)));
}

/** What is typed in place of the selection. */
export function insert({ text, from, to }: Doc, put: string): Doc {
  return cursorAt(text.slice(0, from) + put + text.slice(to), from + put.length);
}

const PAIRS: Readonly<Record<string, string>> = { '{': '}', '[': ']', '(': ')' };

/** Enter, keeping the line's indentation; after an opening bracket, one step more. */
export function newLine(doc: Doc, how: IndentationSetting): Doc {
  const head = doc.text.slice(0, doc.from);
  const own = head.slice(head.lastIndexOf('\n') + 1);
  const lead = leadingBlanks(own);
  const close = PAIRS[own.trimEnd().slice(-1)];
  if (close === undefined) return insert(doc, `\n${lead}`);
  const opened = insert(doc, `\n${lead}${unitOf(how)}`);
  if (!doc.text.slice(doc.to).startsWith(close)) return opened;
  return { ...insert(opened, `\n${lead}`), from: opened.from, to: opened.to };
}
