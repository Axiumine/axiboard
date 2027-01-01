// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where each line of a diff lands on screen, as OpenTUI draws it: what the keys that go to a change, a file or a word
// found scroll to. Nothing of it draws.
import { parseUnifiedDiff, type DiffHunk } from '@axiboard/shared/git-diff-model';
import { documentRegExp } from '@axiboard/shared/text-search';
import type { DiffLayout } from './diff-layout';
import type { FileDiffPart } from './diff-split';

export interface DiffRow {
  /** The text of the line; two when a removed and an added line stand side by side. */
  readonly texts: readonly string[];
  readonly changed: boolean;
}

export interface DiffBlock {
  readonly path: string;
  readonly diff: string;
  /** Empty for a file with no hunk (binary, a rename, a mode): its header lines are drawn as they are. */
  readonly rows: readonly DiffRow[];
  /** The line of the whole view where the file starts, and the one of its first row. */
  readonly top: number;
  readonly first: number;
}

const unifiedRows = (hunk: DiffHunk): DiffRow[] => hunk.lines.filter((line) => line.kind !== 'eof').map((line) => ({ texts: [line.text], changed: line.kind !== 'context' }));

/** Side by side, a run of removed and added lines is a row for each pair. The note of a missing newline ends a run. */
function splitRows(hunk: DiffHunk): DiffRow[] {
  const rows: DiffRow[] = [];
  let removed: string[] = [];
  let added: string[] = [];
  const pair = (): void => {
    for (let at = 0; at < Math.max(removed.length, added.length); at += 1) rows.push({ texts: [removed[at], added[at]].filter((text) => text !== undefined), changed: true });
    removed = [];
    added = [];
  };
  for (const line of hunk.lines) {
    if (line.kind === 'remove') removed.push(line.text);
    else if (line.kind === 'add') added.push(line.text);
    else {
      pair();
      if (line.kind === 'context') rows.push({ texts: [line.text], changed: false });
    }
  }
  pair();
  return rows;
}

/** One block for each file, with its header line when it has a name. `path` names a diff that does not. */
export function blocksOf(parts: readonly FileDiffPart[], layout: DiffLayout, path: string): DiffBlock[] {
  let top = 0;
  return parts.map((part) => {
    const name = part.path || path;
    const rows = parseUnifiedDiff(part.diff).hunks.flatMap(layout === 'split' ? splitRows : unifiedRows);
    const first = top + (name ? 1 : 0);
    const block = { path: name, diff: part.diff, rows, top, first };
    top = first + (rows.length || part.diff.trimEnd().split('\n').length);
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

/** The mark of each row of a file: '›' on the line gone to, '·' on one found. null with no mark to draw. */
export function marksOf(block: DiffBlock, at: number | undefined, found: ReadonlySet<number>): string | null {
  const marks = block.rows.map((_row, index) => {
    const line = block.first + index;
    if (line === at) return '›';
    return found.has(line) ? '·' : ' ';
  });
  return marks.some((mark) => mark !== ' ') ? marks.join('\n') : null;
}
