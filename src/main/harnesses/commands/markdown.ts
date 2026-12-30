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

const isSeparator = (line: string) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line);
const isRow = (line: string) => /^\s*\|/.test(line);

/** A table of a page: its column names, its rows of raw cells and the headings it sits under. */
export interface MarkdownTable {
  headers: string[];
  rows: string[][];
  headings: string[];
}

/**
 * Every table of a page, in order: its column names, its rows (arrays of raw
 * Markdown cells, pipes unescaped) and the headings it sits under, outermost
 * first (`# Title` is level 1).
 */
export function tables(md: string | null | undefined): MarkdownTable[] {
  const lines = String(md || '').split(/\r?\n/);
  const out: MarkdownTable[] = [];
  const headings: { level: number; text: string }[] = [];
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = present(lines[i], 'a line of the page');
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = present(heading[1], 'the marks of a heading').length;
      while (headings.length && present(headings.at(-1), 'the last heading').level >= level) headings.pop();
      headings.push({ level, text: inlineText(heading[2]) });
      continue;
    }
    if (!isRow(line) || !isSeparator(lines[i + 1] || '')) continue;
    const headers = splitRow(line).map(inlineText);
    const rows: string[][] = [];
    let j = i + 2;
    for (let row = lines[j]; row !== undefined && isRow(row); row = lines[++j]) rows.push(splitRow(row));
    out.push({ headers, rows, headings: headings.map((h) => h.text) });
    i = j - 1;
  }
  return out;
}

/** The first table whose columns start with `headers`, or null. */
export function findTable(md: string | null | undefined, headers: string[], { under }: { under?: string } = {}): MarkdownTable | null {
  return tables(md).find((t) => headers.every((h, i) => t.headers[i] === h) && (!under || t.headings.includes(under))) || null;
}

/** The contents of the code spans of a Markdown fragment, in order. */
export function codeSpans(md: string | null | undefined): string[] {
  const out: string[] = [];
  const re = /(`+)([\s\S]*?[^`])\1(?!`)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(md || '')))) out.push(present(m[2], 'the text of a code span').trim());
  return out;
}

const TAGS = /<\/?(kbd|nobr|code|br|b|i|em|strong|sup|sub|span)\b[^>]*>/gi;

/**
 * The plain text of a Markdown fragment: links become their text, emphasis
 * and code marks go, a few inline HTML tags (kbd, nobr, code…) are removed.
 * Other angle brackets stay: `<Esc>` or `<path>` are text in these pages.
 */
export function inlineText(md: string | null | undefined): string {
  let text = String(md || '');
  text = text.replace(/!\[([^\]]*)]\([^)]*\)/g, '$1');
  // Twice, for a link whose text holds a code span with brackets.
  for (let k = 0; k < 2; k++) text = text.replace(/\[([^\]]*)]\((?:[^()]|\([^)]*\))*\)/g, '$1');
  text = text.replace(TAGS, '');
  text = text.replace(/\{"([^"]*)"}/g, '$1');
  text = text.replace(/(\*\*|__)(.+?)\1/g, '$2');
  text = text.replace(/(^|[^\w*])\*(?!\s)([^*]+?)\*(?!\w)/g, '$1$2');
  text = text.replace(/(^|\W)_(?!\s)([^_]+?)_(?!\w)/g, '$1$2');
  text = text.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, '$2');
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * The sentences of a plain text. A sentence ends at ". ", "! " or "? " before
 * a capital, a digit, a quote or a code-ish character, so "v2.1.212" and
 * "e.g. foo" do not split it.
 */
export function sentences(text: string | null | undefined): string[] {
  return String(text || '')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'`(/\-[])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The first `n` sentences, at most `max` characters (cut on a word, with "…"). */
export function firstSentences(text: string | null | undefined, n = 2, max = 320): string {
  let out = '';
  for (const sentence of sentences(text).slice(0, n)) {
    const next = out ? `${out} ${sentence}` : sentence;
    if (out && next.length > max) break;
    out = next;
  }
  if (out.length > max) out = `${out.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
  return out;
}

/** Lower-case words joined with dashes, for ids. */
export function slug(text: string | null | undefined): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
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
