// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reading what `git merge-tree --write-tree -z --name-only --messages` writes, and the conflict markers of the files it
// merged. The commits given to merge-tree are full hashes, so a marker is known by the hash after it, and a line of the
// file that only looks like one is not taken for it.

import type { ConflictBlock } from '../common/pull-conflicts';

/** The lines kept around a conflict. */
export const CONTEXT_LINES = 3;
/** The most lines the blocks of one file carry. */
export const MAX_FILE_LINES = 600;

export interface MergedTree {
  tree: string;
  paths: string[];
  /** git's words about each conflicting path. */
  messages: Map<string, string[]>;
}

/**
 * The tree, then the conflicting paths up to an empty field, then the messages: how many paths, the paths, the kind of
 * message and its words.
 */
export function parseMergeTree(output: string): MergedTree {
  const fields = output.split('\0');
  const end = fields.indexOf('', 1);
  const messages = new Map<string, string[]>();
  let at = end + 1;
  while (end > 0 && Number(fields[at]) > 0) {
    const count = Number(fields[at]);
    const kind = fields[at + count + 1] ?? '';
    const words = (fields[at + count + 2] ?? '').trim();
    if (kind.startsWith('CONFLICT')) {
      for (const path of fields.slice(at + 1, at + count + 1)) messages.set(path, [...(messages.get(path) ?? []), words]);
    }
    at += count + 3;
  }
  return { tree: fields[0] ?? '', paths: end > 0 ? fields.slice(1, end) : [], messages };
}

type Side = 'ours' | 'base' | 'theirs';

/** The index of the marker that ends the block opened at `start`, with where each side starts; null when it never ends. */
function markersFrom(lines: string[], start: number, theirs: string): { base: number; middle: number; end: number } | null {
  let base = -1;
  let middle = -1;
  for (let at = start + 1; at < lines.length; at++) {
    const line = lines[at] ?? '';
    if (middle < 0 && line.startsWith('|||||||')) base = at;
    else if (middle < 0 && line === '=======') middle = at;
    else if (middle >= 0 && line.startsWith(`>>>>>>> ${theirs}`)) return { base, middle, end: at };
  }
  return null;
}

function blockAt(lines: string[], start: number, marks: { base: number; middle: number; end: number }, shown: number): ConflictBlock {
  const { base, middle, end } = marks;
  return {
    line: start + 1,
    before: lines.slice(Math.max(shown + 1, start - CONTEXT_LINES), start),
    ours: lines.slice(start + 1, base < 0 ? middle : base),
    base: base < 0 ? null : lines.slice(base + 1, middle),
    theirs: lines.slice(middle + 1, end),
    after: lines.slice(end + 1, end + 1 + CONTEXT_LINES),
  };
}

const sizeOf = (block: ConflictBlock): number => (['ours', 'base', 'theirs'] as Side[]).reduce((all, side) => all + (block[side]?.length ?? 0), 0);

/** The lines after a block stop where the next one starts. */
function trimAfter(blocks: ConflictBlock[], nextStart: number): void {
  const last = blocks.at(-1);
  if (!last) return;
  const end = last.line + sizeOf(last) + (last.base ? 3 : 2);
  last.after = last.after.slice(0, Math.max(0, nextStart - end));
}

/** The conflicts written in a merged file; `cut` when they are more than the page takes. */
export function conflictBlocks(text: string, ours: string, theirs: string): { blocks: ConflictBlock[]; cut: boolean } {
  const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
  const blocks: ConflictBlock[] = [];
  let taken = 0;
  let previousEnd = -1;
  let at = -1;
  while (++at < lines.length) {
    if (!lines[at]?.startsWith(`<<<<<<< ${ours}`)) continue;
    const marks = markersFrom(lines, at, theirs);
    if (!marks) break;
    trimAfter(blocks, at);
    // What the block before already shows after itself is not shown again.
    const block = blockAt(lines, at, marks, previousEnd + (blocks.at(-1)?.after.length ?? 0));
    taken += sizeOf(block);
    if (taken > MAX_FILE_LINES) return { blocks, cut: true };
    blocks.push(block);
    previousEnd = marks.end;
    at = marks.end;
  }
  return { blocks, cut: false };
}
