// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is suggested at the cursor, as the desktop's editor: the language server's items, then the words of the file, each
// name once; which of them match what is typed, and what the text is once one is taken.
import { isList, isRecord } from '@axiboard/shared/is-record';
import { lineStartsOf, offsetAt, type TextEdit } from '@axiboard/shared/text-edits';
import type { Doc } from './editor-doc';
import { expandSnippet } from './code-snippet';

export interface Item {
  readonly label: string;
  readonly detail: string;
  readonly doc: string;
  /** What is typed is matched against it, and the order is by `sort`. */
  readonly filter: string;
  readonly sort: string;
  readonly insert: string;
  /** Where the text it replaces starts. */
  readonly from: number;
  readonly snippet: boolean;
  /** Changes elsewhere in the file that come with it, as an import. */
  readonly extra: readonly TextEdit[];
}

export interface Offer {
  readonly items: readonly Item[];
  /** The server would say more for a longer prefix. */
  readonly incomplete: boolean;
}

const WORD = /[\p{L}\p{N}_$]/u;

export const isWordChar = (char: string): boolean => WORD.test(char);

/** Where the word that ends at the cursor starts. */
export function wordStartAt(text: string, cursor: number): number {
  let from = cursor;
  while (from > 0 && isWordChar(text.charAt(from - 1))) from -= 1;
  return from;
}

/** No more of a large file than this around the cursor is read for its words. */
const WORDS_WINDOW = 200_000;
const WORDS = /[\p{L}\p{N}_$]+/gu;

/** The words of the file, but for the one being typed. */
export function wordItems(text: string, cursor: number): Item[] {
  const from = wordStartAt(text, cursor);
  const start = Math.max(0, from - WORDS_WINDOW);
  const around = `${text.slice(start, from)} ${text.slice(cursor, cursor + WORDS_WINDOW)}`;
  return [...new Set(around.match(WORDS))].map((word) => ({ label: word, detail: '', doc: '', filter: word, sort: word, insert: word, from, snippet: false, extra: [] }));
}

const KINDS: readonly string[] = ['text', 'method', 'function', 'constructor', 'field', 'variable', 'class', 'interface', 'module', 'property', 'unit', 'value', 'enum', 'keyword', 'snippet', 'colour', 'file', 'reference', 'folder', 'member', 'constant', 'struct', 'event', 'operator', 'type parameter'];

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A documentation: a string, or { kind, value }. */
export const documentationOf = (value: unknown): string => (isRecord(value) ? textOf(value['value']) : textOf(value));

const isPosition = (value: unknown): value is { line: number; character: number } => isRecord(value) && typeof value['line'] === 'number' && typeof value['character'] === 'number';

function editOf(value: unknown): TextEdit[] {
  const { range, newText } = isRecord(value) ? value : {};
  const { start, end } = isRecord(range) ? range : {};
  return isPosition(start) && isPosition(end) && typeof newText === 'string' ? [{ range: { start, end }, newText }] : [];
}

/** What an answer gives to every item that does not say it itself. */
interface Defaults {
  readonly range: unknown;
  readonly format: unknown;
}

interface Asked {
  readonly text: string;
  readonly lines: number[];
  readonly wordStart: number;
}

/** Where a range of an item or of the answer starts, which is either a Range or { insert, replace }. */
function startOfRange(range: unknown): unknown {
  if (!isRecord(range)) return undefined;
  const plain = isRecord(range['insert']) ? range['insert'] : range;
  return plain['start'];
}

function fromOf(edit: Record<string, unknown>, defaults: Defaults, { text, lines, wordStart }: Asked): number {
  const start = startOfRange(edit['range'] ?? edit['insert'] ?? defaults.range);
  return isPosition(start) ? offsetAt(text, lines, start) : wordStart;
}

/** What an item puts, and where: its edit's text, else the words it says to insert, else its label. */
function putOf(value: Readonly<Record<string, unknown>>, label: string, defaults: Defaults, asked: Asked): Pick<Item, 'insert' | 'from' | 'snippet'> {
  const { textEdit, textEditText, insertText, insertTextFormat } = value;
  const edit = isRecord(textEdit) ? textEdit : {};
  const insert = [edit['newText'], textEditText, insertText].map(textOf).find(Boolean) ?? label;
  return { insert, from: fromOf(edit, defaults, asked), snippet: (insertTextFormat ?? defaults.format) === 2 };
}

function itemOf(value: unknown, defaults: Defaults, asked: Asked): Item[] {
  if (!isRecord(value) || typeof value['label'] !== 'string') return [];
  const { label, detail, documentation, filterText, sortText, additionalTextEdits, kind } = value;
  return [
    {
      label,
      detail: textOf(detail) || textOf(KINDS[Number(kind) - 1]),
      doc: documentationOf(documentation),
      filter: textOf(filterText) || label,
      sort: textOf(sortText) || label,
      extra: isList(additionalTextEdits) ? additionalTextEdits.flatMap(editOf) : [],
      ...putOf(value, label, defaults, asked),
    },
  ];
}

/** A server's answer (a list, or { items, isIncomplete, itemDefaults }) about `text`, asked at `cursor`. */
export function serverItems(answer: unknown, text: string, cursor: number): Offer {
  const list = isRecord(answer) ? answer : {};
  const given: unknown = isList(answer) ? answer : list['items'];
  const own = isRecord(list['itemDefaults']) ? list['itemDefaults'] : {};
  const defaults = { range: own['editRange'], format: own['insertTextFormat'] };
  const asked = { text, lines: lineStartsOf(text), wordStart: wordStartAt(text, cursor) };
  return { items: isList(given) ? given.flatMap((one) => itemOf(one, defaults, asked)) : [], incomplete: list['isIncomplete'] === true };
}

/** The server's items first: a name it knows is not offered again as a plain word. */
export function merged(server: readonly Item[], words: readonly Item[]): Item[] {
  const known = new Set(server.map((item) => item.label));
  return [...server, ...words.filter((item) => !known.has(item.label))];
}

/** Whether the letters of `typed` are in `name`, in order. */
function inOrder(name: string, typed: string): boolean {
  let at = 0;
  for (const letter of typed) {
    at = name.indexOf(letter, at) + 1;
    if (at === 0) return false;
  }
  return true;
}

/** 0 for a name that starts with it, 1 for one that has its letters, null for the others. */
function rankOf(item: Item, typed: string): number | null {
  const name = item.filter.toLowerCase();
  if (name.startsWith(typed)) return 0;
  return inOrder(name, typed) ? 1 : null;
}

const MOST = 200;
const collator = new Intl.Collator();

/** The items that match what is typed before the cursor, the best first. */
export function matching(items: readonly Item[], text: string, cursor: number): Item[] {
  const ranked = items.flatMap((item) => {
    if (item.from > cursor) return [];
    const rank = rankOf(item, text.slice(item.from, cursor).toLowerCase());
    return rank === null ? [] : [{ item, rank }];
  });
  return ranked
    .toSorted((a, b) => a.rank - b.rank || collator.compare(a.item.sort, b.item.sort) || collator.compare(a.item.label, b.item.label))
    .slice(0, MOST)
    .map(({ item }) => item);
}

interface Span {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

/** The changes that come with an item, above what it replaces: one that reaches into the typing is left out. */
function above(text: string, item: Item): Span[] {
  const lines = lineStartsOf(text);
  return item.extra.map(({ range, newText }) => ({ from: offsetAt(text, lines, range.start), to: offsetAt(text, lines, range.end), insert: newText })).filter((span) => span.to <= item.from);
}

/** The text once the item is taken at the cursor, and what of it is then selected. */
export function accept(text: string, cursor: number, item: Item): Doc {
  const put = item.snippet ? expandSnippet(item.insert) : { text: item.insert, from: item.insert.length, to: item.insert.length };
  const spans = above(text, item);
  const all = [{ from: item.from, to: cursor, insert: put.text }, ...spans].toSorted((a, b) => b.from - a.from);
  const next = all.reduce((out, { from, to, insert }) => out.slice(0, from) + insert + out.slice(to), text);
  const start = spans.reduce((sum, { from, to, insert }) => sum + insert.length - (to - from), item.from);
  return { text: next, from: start + put.from, to: start + put.to };
}
