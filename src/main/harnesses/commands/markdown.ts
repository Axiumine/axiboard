// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reading the Markdown of the CLIs' documentation pages: their tables, the
// text of a cell, its code spans and its first sentences.
//
// The command catalog is built from these pages twice: by
// scripts/build-command-catalog.mjs, which writes the snapshot packed with the
// app, and by the refresh at run time. Both use this file, so it has no
// dependencies and never touches the disk or the network.
import type { CommandDraft, CommandEntry } from './types';
import { present } from '../../../common/present';
import { isList } from '../../../common/unknown-values';

/** Split a table row on its unescaped pipes; `\|` stays a literal pipe. */
export function splitRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (ch === '\\' && text[i + 1] === '|') {
      cell += '|';
      i++;
      continue;
    }
    if (ch === '|') {
      cells.push(cell.trim());
      cell = '';
      continue;
    }
    cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}

/** Whether a line is the row under a table's header: a cell of dashes each, a colon at either end at will. */
const isSeparator = (line: string): boolean => {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|')) text = text.slice(0, -1);
  return text.split('|').every((cell) => /^:?-+:?$/.test(cell.trim()));
};
const isRow = (line: string) => /^\s*\|/.test(line);

/** A table of a page: its column names, its rows of raw cells and the headings it sits under. */
export interface MarkdownTable {
  headers: string[];
  rows: string[][];
  headings: string[];
}

/** A Markdown heading: its level and its title, the closing "#"s aside; null for another line. */
function headingOf(line: string): { level: number; title: string } | null {
  const marks = /^(#{1,6})\s+/.exec(line);
  if (!marks) return null;
  const rest = line.slice(marks[0].length).trimEnd();
  let end = rest.length;
  while (rest[end - 1] === '#') end--;
  const title = rest.slice(0, end).trimEnd();
  return /[\n\r\u2028\u2029]/.test(title) ? null : { level: present(marks[1], 'the marks of a heading').length, title };
}

/** Puts a heading in the path of those a table sits under: the ones at its level and below are left. */
function enterHeading(headings: { level: number; text: string }[], { level, title }: { level: number; title: string }): void {
  while (headings.length && present(headings.at(-1), 'the last heading').level >= level) headings.pop();
  headings.push({ level, text: inlineText(title) });
}

/** The raw cells of the table rows from `from` on, and the first line after them. */
function rowsFrom(lines: string[], from: number): { rows: string[][]; end: number } {
  const rows: string[][] = [];
  let j = from;
  for (let row = lines[j]; row !== undefined && isRow(row); row = lines[++j]) rows.push(splitRow(row));
  return { rows, end: j };
}

/**
 * Every table of a page, in order: its column names, its rows (arrays of raw
 * Markdown cells, pipes unescaped) and the headings it sits under, outermost
 * first (`# Title` is level 1).
 */
export function tables(md: string | null | undefined): MarkdownTable[] {
  const lines = (md || '').split(/\r?\n/);
  const out: MarkdownTable[] = [];
  const headings: { level: number; text: string }[] = [];
  let fence = false;
  let i = 0;
  while (i < lines.length) {
    const line = present(lines[i], 'a line of the page');
    let next = i + 1;
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    else if (!fence) {
      const heading = headingOf(line);
      if (heading) enterHeading(headings, heading);
      else if (isRow(line) && isSeparator(lines[next] || '')) {
        const headers = splitRow(line).map(inlineText);
        const { rows, end } = rowsFrom(lines, i + 2);
        out.push({ headers, rows, headings: headings.map((h) => h.text) });
        next = end;
      }
    }
    i = next;
  }
  return out;
}

/** The first table whose columns start with `headers`, or null. */
export function findTable(md: string | null | undefined, headers: string[], { under }: { under?: string } = {}): MarkdownTable | null {
  return tables(md).find((t) => headers.every((h, i) => t.headers[i] === h) && (!under || t.headings.includes(under))) || null;
}

/** A code span: where it starts and ends, the backticks included, and what is between them. */
interface CodeSpan {
  start: number;
  end: number;
  content: string;
}

/** The first of `places` after `after`: they are in falling order, and those passed are dropped. */
function firstAfter(places: number[] | undefined, after: number): number | undefined {
  for (let top = places?.at(-1); top !== undefined; top = places?.at(-1)) {
    if (top > after) return top;
    places?.pop();
  }
  return undefined;
}

/** The run of backticks that closes what the run `open` of `length` opens: of the lengths it can, the longest. */
function closingRun(byLength: Map<number, number[]>, open: number, length: number): number | undefined {
  for (let marks = length; marks > 0; marks--) {
    const close = firstAfter(byLength.get(marks), open);
    if (close !== undefined) return close;
  }
  return undefined;
}

/**
 * The code spans of a fragment, in order: opened by backticks and closed by a later run of as many (of fewer, when no
 * run is that long: the others are of the text). Each run is looked at once.
 */
function spans(text: string): CodeSpan[] {
  const runs = [...text.matchAll(/`+/g)];
  const byLength = new Map<number, number[]>();
  for (let i = runs.length - 1; i >= 0; i--) {
    const { length } = present(runs[i], 'a run of backticks')[0];
    const places = byLength.get(length);
    if (places) places.push(i);
    else byLength.set(length, [i]);
  }
  const out: CodeSpan[] = [];
  let i = 0;
  while (i < runs.length) {
    const open = present(runs[i], 'a run of backticks');
    const at = closingRun(byLength, i, open[0].length);
    if (at === undefined) {
      i++;
      continue;
    }
    const close = present(runs[at], 'the closing run');
    const marks = close[0].length;
    out.push({ start: open.index, end: close.index + marks, content: text.slice(open.index + marks, close.index) });
    i = at + 1;
  }
  return out;
}

/** The contents of the code spans of a Markdown fragment, in order. */
export function codeSpans(md: string | null | undefined): string[] {
  return spans(md || '').map((span) => span.content.trim());
}

/** `text` with the backticks of its code spans taken off. */
function unmarked(text: string): string {
  let out = '';
  let from = 0;
  for (const span of spans(text)) {
    out += text.slice(from, span.start) + span.content;
    from = span.end;
  }
  return out + text.slice(from);
}

/**
 * For each "](" of `text` that opens a link's target, where its ")" is: one pair of parentheses may stand inside.
 * Read from the end, so each place is looked at once.
 */
function targetEnds(text: string): Map<number, number> {
  const ends = new Map<number, number>();
  let end = -1; // where a target that starts here closes
  let beyond = -1; // the same, for a target that starts after the next ")"
  for (let k = text.length - 1; k >= 2; k--) {
    if (text[k] === ')') {
      beyond = end;
      end = k;
    } else if (text[k] === '(') end = beyond;
    if (end >= 0 && text.startsWith('](', k - 2)) ends.set(k - 2, end);
  }
  return ends;
}

/** `text` with each link ("[text](target)") replaced by its text. */
function unlinked(text: string): string {
  const ends = targetEnds(text);
  let out = '';
  let from = 0;
  let open = text.indexOf('[');
  while (open >= 0) {
    const close = text.indexOf(']', open + 1);
    if (close < 0) break;
    const end = ends.get(close);
    if (end !== undefined) {
      out += text.slice(from, open) + text.slice(open + 1, close);
      from = end + 1;
    }
    // Every "[" before this "]" closes on it, so none of them is a link when the first is not.
    open = text.indexOf('[', end === undefined ? close + 1 : from);
  }
  return out + text.slice(from);
}

const TAGS = /<\/?(kbd|nobr|code|br|b|i|em|strong|sup|sub|span)\b[^>]*>/gi;

/**
 * The plain text of a Markdown fragment: links become their text, emphasis
 * and code marks go, a few inline HTML tags (kbd, nobr, code…) are removed.
 * Other angle brackets stay: `<Esc>` or `<path>` are text in these pages.
 */
export function inlineText(md: string | null | undefined): string {
  let text = md || '';
  text = text.replace(/!\[([^\]]*)]\([^)]*\)/g, '$1');
  // Twice, for a link whose text holds a code span with brackets.
  text = unlinked(unlinked(text));
  text = text.replace(TAGS, '');
  text = text.replace(/\{"([^"]*)"}/g, '$1');
  text = text.replace(/(\*\*|__)(.+?)\1/g, '$2');
  text = text.replace(/(^|[^\w*])\*(?!\s)([^*]+?)\*(?!\w)/g, '$1$2');
  text = text.replace(/(^|\W)_(?!\s)([^_]+?)_(?!\w)/g, '$1$2');
  text = unmarked(text);
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * The sentences of a plain text. A sentence ends at ". ", "! " or "? " before
 * a capital, a digit, a quote or a code-ish character, so "v2.1.212" and
 * "e.g. foo" do not split it.
 */
export function sentences(text: string | null | undefined): string[] {
  return (text || '')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'`(/\-[])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** `text` up to the space before its last word; all of it when it is one word. */
function withoutLastWord(text: string): string {
  let at = text.length;
  while (at > 0 && !/\s/.test(text.charAt(at - 1))) at--;
  return at === 0 ? text : text.slice(0, at).trimEnd();
}

/** The first `n` sentences, at most `max` characters (cut on a word, with "…"). */
export function firstSentences(text: string | null | undefined, n = 2, max = 320): string {
  let out = '';
  for (const sentence of sentences(text).slice(0, n)) {
    const next = out ? `${out} ${sentence}` : sentence;
    if (out && next.length > max) break;
    out = next;
  }
  if (out.length > max) out = `${withoutLastWord(out.slice(0, max - 1))}…`;
  return out;
}

/** Lower-case words joined with dashes, for ids. */
export function slug(text: string | null | undefined): string {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** `base`, or with a number after it when it is taken. */
export function freeId(base: string, taken: ReadonlySet<string>): string {
  let id = base;
  let n = 2;
  while (taken.has(id)) {
    id = `${base}-${n}`;
    n++;
  }
  return id;
}

/**
 * From `from` of `text`, the run of what `item` matches, each one followed or not by what `join` does: '' where no item
 * is. Both expressions are sticky.
 */
export function runAt(text: string, from: number, item: RegExp, join: RegExp): string {
  let end = from;
  item.lastIndex = from;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- sticky, one of the expressions its callers write in the code: read from one place only
  while (item.test(text)) {
    end = item.lastIndex;
    join.lastIndex = end;
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- sticky, one of the expressions its callers write in the code: read from one place only
    if (join.test(text)) end = join.lastIndex;
    item.lastIndex = end;
  }
  return text.slice(from, end);
}

/** The place of the quote that closes the string opened at `open`; past the end when none does. */
function stringEnd(text: string, open: number): number {
  const quote = text.charAt(open);
  let i = open + 1;
  while (i < text.length && text[i] !== quote) i += text[i] === '\\' ? 2 : 1;
  return i;
}

/** From the `{` at `open` of a source, the place of its `}`, or -1; a string in one of `quotes` is stepped over. */
export function closingBrace(text: string, open: number, quotes: string): number {
  let depth = 0;
  let i = open;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (quotes.includes(ch)) i = stringEnd(text, i);
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return i;
    i++;
  }
  return -1;
}

/** The entry without its empty fields (undefined, '' or an empty list). */
export function compact(entry: CommandDraft): CommandEntry;
export function compact(entry: object): object {
  const isEmpty = (value: unknown): boolean => value === undefined || value === '' || (isList(value) && !value.length);
  const kept = { ...entry };
  for (const [key, value] of Object.entries({ ...entry })) if (isEmpty(value)) Reflect.deleteProperty(kept, key);
  return kept;
}

/**
 * What is wrong with the entries read from the docs, as messages: too few of a
 * kind, a name that should be there and is not (`expected` lists each kind
 * with its least count and the names it must have), an id twice, an entry
 * without a description.
 */
export function entryProblems(entries: CommandEntry[], expected: Array<[kind: string, min: number, required: string[]]>): string[] {
  const problems: string[] = [];
  for (const [kind, min, required] of expected) {
    const list = entries.filter((e) => e.kind === kind);
    if (list.length < min) problems.push(`${kind}: ${list.length} entries, expected at least ${min}`);
    const names = new Set(list.flatMap((e) => [e.name, ...(e.aliases || [])]));
    for (const name of required) if (!names.has(name)) problems.push(`${kind}: ${name} is missing`);
  }
  const ids = new Set<string>();
  for (const e of entries) {
    if (ids.has(e.id)) problems.push(`duplicate id ${e.id}`);
    ids.add(e.id);
    if (!e.description) problems.push(`${e.id}: no description`);
  }
  return problems;
}
