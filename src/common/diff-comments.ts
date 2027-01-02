// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments on the lines of a diff, as a window sends them to the main process, and how much one may hold. The
// window writes and places them (renderer/views/diff-comments); the main process makes the message (main/checks).

export const COMMENT_MAX = 4000;
export const CODE_LINES_MAX = 20;
export const CODE_MAX = 2000;
export const MESSAGE_MAX = 20_000;
export const COMMENTS_MAX = 200;

/** The first and the last line of a range, as one side of the diff numbers them. */
export type LineRange = [first: number, last: number];

export interface DiffComment {
  /** From the root of the repository. */
  path: string;
  /** What a renamed file was called. */
  from?: string;
  /** The diff it is on: one of the two of what is not committed, or that of all the branch. */
  where: 'unstaged' | 'staged' | 'branch';
  /** Null when no line of it is on that side. */
  old: LineRange | null;
  new: LineRange | null;
  /** Its lines as the diff has them, each with its sign; those left out are counted in `more`. */
  code: string;
  more: number;
  text: string;
}

/** `isOutdated`: its lines are not in the diff any more. */
export type SentDiffComment = DiffComment & { isOutdated: boolean };

export interface DiffCommentsRequest {
  repo: string;
  comments: SentDiffComment[];
}

/** A line of a diff as it is kept: one that is longer than a whole quote may be is cut, and says so. */
export const clipLine = (line: string): string => (line.length > CODE_MAX ? `${line.slice(0, CODE_MAX - 1)}…` : line);

/** What is kept of the lines a comment is on. */
export function clipCode(lines: readonly string[]): { code: string; more: number } {
  const kept: string[] = [];
  let length = -1;
  for (const line of lines.slice(0, CODE_LINES_MAX).map(clipLine)) {
    length += line.length + 1;
    if (length > CODE_MAX) break;
    kept.push(line);
  }
  return { code: kept.join('\n'), more: lines.length - kept.length };
}
