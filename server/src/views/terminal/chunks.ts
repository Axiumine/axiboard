// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The single changes of a proposed diff, to accept some and reject the others, as the desktop's inline diff does with
// the buttons on each change.
import { lineDiff } from '@axiboard/shared/git-line-diff';
import type { PendingDiff } from '@axiboard/shared/ide-diffs';
import type { Link } from '../../link/link';

export interface Chunk {
  /** Where it starts in the old file, from 0, and how many of its lines it takes. */
  readonly at: number;
  readonly count: number;
  readonly removed: readonly string[];
  readonly added: readonly string[];
}

const linesOf = (text: string): string[] => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

/** The changes, each with no unchanged line in it; none when there are too many to tell apart. */
export function chunksOf({ oldContent, newContent }: PendingDiff): Chunk[] {
  const lines = lineDiff(oldContent, newContent, 0);
  const heads = lines.flatMap((line, at) => (line.kind === 'hunk' ? [at] : []));
  return heads.map((head, n) => {
    // '@@ -3,2 +3,1 @@': where it starts in the old file; an insertion names the line before it.
    const [start, count] = String(String(lines[head]?.text).split(' ')[1]).slice(1).split(',').map(Number);
    const body = lines.slice(head + 1, heads[n + 1] ?? lines.length);
    const textsOf = (kind: 'add' | 'del'): string[] => body.filter((line) => line.kind === kind).map((line) => line.text.slice(1));
    return { at: Number(start) - Math.min(1, Number(count)), count: Number(count), removed: textsOf('del'), added: textsOf('add') };
  });
}

/** The file with the changes that are not `dropped`. */
export function composed({ oldContent, newContent }: PendingDiff, chunks: readonly Chunk[], dropped: ReadonlySet<number>): string {
  const old = linesOf(oldContent);
  const parts: (readonly string[])[] = [];
  let done = 0;
  /** The last line is of a change taken: the proposed file says whether it ends with a newline. */
  let toEnd = false;
  for (const [n, chunk] of chunks.entries()) {
    if (dropped.has(n)) continue;
    parts.push(old.slice(done, chunk.at), chunk.added);
    done = chunk.at + chunk.count;
    toEnd = done === old.length;
  }
  parts.push(old.slice(done));
  const text = parts.flat().join('\n');
  const ends = (toEnd ? newContent : oldContent).endsWith('\n');
  return text && ends ? `${text}\n` : text;
}

/** Answers with the text to take: as proposed is an accept, another an accept with it, none a reject. */
export function answerDiff(link: Link, { sessionId, diffId, newContent }: PendingDiff, text: string | null): Promise<{ ok: boolean }> {
  if (text === null) return link.request('mcp-diff-response', sessionId, diffId, 'reject');
  if (text === newContent) return link.request('mcp-diff-response', sessionId, diffId, 'accept');
  return link.request('mcp-diff-accept-edited', sessionId, diffId, text);
}
