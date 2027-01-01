// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where each line of a diff lands on screen, as OpenTUI draws it: what the keys that go to a change, a file or a word
// found scroll to, and which line of which file is in front. Nothing of it draws.
import { parseUnifiedDiff, type DiffHunk, type ParsedDiff } from '@axiboard/shared/git-diff-model';
import { diffNote } from '@axiboard/shared/git-diff-note';
import { documentRegExp } from '@axiboard/shared/text-search';
import type { DiffLayout } from './diff-layout';
import { isCombined, type FileDiffPart } from './diff-split';

export interface DiffRow {
  /** The text of the line; two when a removed and an added line stand side by side. */
  readonly texts: readonly string[];
  readonly changed: boolean;
  /** The line of the file as it is after the change, from 1: for a removed one, where it stood. */
  readonly line: number;
}

export interface DiffBlock {
  readonly path: string;
  readonly diff: string;
  /** Empty for a file with no hunk (binary, a rename, a mode). */
  readonly rows: readonly DiffRow[];
  /** What the header says in words: new, deleted, renamed, mode changed, binary. */
  readonly note: string;
  /** Of a file with no hunk and no such words: what its diff says, without the names. */
  readonly raw: string;
  /** Of a conflict: the rows are git's own lines, drawn as they are. */
  readonly combined: boolean;
  /** The change deletes the file. */
  readonly deleted: boolean;
  /** The line of the whole view where the file starts, and the one of its first row. */
  readonly top: number;
  readonly first: number;
}

const newStart = (hunk: DiffHunk): number => Math.max(1, hunk.newStart);

function unifiedRows(hunk: DiffHunk): DiffRow[] {
  const rows: DiffRow[] = [];
  let line = newStart(hunk);
  for (const { kind, text } of hunk.lines) {
    if (kind === 'eof') continue;
    rows.push({ texts: [text], changed: kind !== 'context', line });
    if (kind !== 'remove') line += 1;
  }
  return rows;
}

/** Side by side, a run of removed and added lines is a row for each pair. The note of a missing newline ends a run. */
function splitRows(hunk: DiffHunk): DiffRow[] {
  const rows: DiffRow[] = [];
  let removed: string[] = [];
  let added: string[] = [];
  let line = newStart(hunk);
  const pair = (): void => {
    for (let at = 0; at < Math.max(removed.length, added.length); at += 1) {
      rows.push({ texts: [removed[at], added[at]].filter((text) => text !== undefined), changed: true, line });
      if (at < added.length) line += 1;
    }
    removed = [];
    added = [];
  };
  for (const { kind, text } of hunk.lines) {
    if (kind === 'remove') removed.push(text);
    else if (kind === 'add') added.push(text);
    else {
      pair();
      if (kind === 'context') {
        rows.push({ texts: [text], changed: false, line });
        line += 1;
      }
    }
  }
  pair();
  return rows;
}

/** The lines of a combined diff from its first "@@@" on: a line with a "-" in its signs is not in the file. */
function combinedRows(diff: string): DiffRow[] {
  const lines = diff.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const rows: DiffRow[] = [];
  let line = 0;
  let signs = 0;
  for (const text of lines) {
    const head = /^(@@+) [-\d, ]+\+(\d+)/.exec(text);
    if (head) {
      signs = String(head[1]).length - 1;
      line = Math.max(1, Number(head[2]));
      rows.push({ texts: [text], changed: false, line });
    } else if (signs && !text.startsWith('\\')) {
      const mine = text.slice(0, signs);
      rows.push({ texts: [text], changed: mine.trim() !== '', line });
      if (!mine.includes('-')) line += 1;
    }
  }
  return rows;
}

const HEADERS = ['diff --git ', '--- ', '+++ ', 'index '];

const rawOf = (diff: string): string =>
  diff
    .split('\n')
    .filter((line) => line && !HEADERS.some((start) => line.startsWith(start)))
    .join('\n');

function rowsOf(diff: string, parsed: ParsedDiff, layout: DiffLayout): DiffRow[] {
  if (isCombined(diff)) return combinedRows(diff);
  return parsed.hunks.flatMap(layout === 'split' ? splitRows : unifiedRows);
}

const heightOf = (text: string): number => (text ? text.split('\n').length : 0);

/** One block for each file, with its header line when it has a name. `path` names a diff that does not. */
export function blocksOf(parts: readonly FileDiffPart[], layout: DiffLayout, path: string): DiffBlock[] {
  let top = 0;
  return parts.map((part) => {
    const name = part.path || path;
    const parsed = parseUnifiedDiff(part.diff);
    const rows = rowsOf(part.diff, parsed, layout);
    const note = diffNote(parsed);
    const raw = rows.length || note ? '' : rawOf(part.diff);
    const first = top + (name ? 1 : 0) + (note ? 1 : 0);
    const block = { path: name, diff: part.diff, rows, note, raw, combined: isCombined(part.diff), deleted: parsed.isDeleted, top, first };
    top = first + (rows.length || heightOf(raw));
    return block;
  });
}

const linesWhere = (blocks: readonly DiffBlock[], wanted: (row: DiffRow, before: DiffRow | undefined) => boolean): number[] => blocks.flatMap((block) => block.rows.flatMap((row, at) => (wanted(row, block.rows[at - 1]) ? [block.first + at] : [])));

/** The line where each run of changed lines starts. */
export const changesOf = (blocks: readonly DiffBlock[]): number[] => linesWhere(blocks, (row, before) => row.changed && !before?.changed);

/** The lines that hold the words, in any case. */
export function matchesOf(blocks: readonly DiffBlock[], query: string): number[] {
  if (!query) return [];
  const words = documentRegExp({ query });
  return linesWhere(blocks, (row) => row.texts.some((text) => text.search(words) >= 0));
}

/** The first of `lines` (in order) after `from`, or the last before it, around the end. */
export function stepLine(lines: readonly number[], from: number, direction: 1 | -1): number | undefined {
  if (direction > 0) return lines.find((line) => line > from) ?? lines[0];
  return lines.findLast((line) => line < from) ?? lines.at(-1);
}

export interface DiffPlace {
  readonly path: string;
  /** From 1, in the file as it is after the change. */
  readonly line: number;
  /** The change deletes the file: there is none to open. */
  readonly deleted?: boolean | undefined;
}

const placeOf = ({ path, deleted }: DiffBlock, line: number): DiffPlace => (deleted ? { path, line, deleted } : { path, line });

/** The file and line of the first change at or below line `from` of the view, else of the last one above. */
export function placeAt(blocks: readonly DiffBlock[], from: number): DiffPlace | null {
  const changed = blocks.flatMap((block) => block.rows.flatMap((row, at) => (row.changed ? [{ block, line: row.line, at: block.first + at }] : [])));
  const found = changed.find((one) => one.at >= from) ?? changed.at(-1);
  if (found) return placeOf(found.block, found.line);
  const [first] = blocks;
  return first ? placeOf(first, 1) : null;
}

/** The mark of each row of a file: '›' on the line gone to, '·' on one found. null with no mark to draw. */
export function marksOf(block: DiffBlock, at: number | undefined, found: ReadonlySet<number>): string | null {
  const marks = block.rows.map((_row, index) => {
    const line = block.first + index;
    if (line === at) return '›';
    return found.has(line) ? '·' : ' ';
  });
  return marks.some((mark) => mark !== ' ') ? marks.join('\n') : null;
}
