// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments on the lines of a diff, and how much one may hold. An interface writes and places them
// (diff-comment-anchor.ts); the main process makes the message of them (src/main/checks).
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.

const COMMENT_MAX = 4000;
const CODE_LINES_MAX = 20;
const CODE_MAX = 2000;
const MESSAGE_MAX = 20_000;
const COMMENTS_MAX = 200;

/** The first and the last line of a range, as one side of the diff numbers them. */
type LineRange = [first: number, last: number];

interface DiffComment {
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
type SentDiffComment = DiffComment & { isOutdated: boolean };

interface DiffCommentsRequest {
  repo: string;
  comments: SentDiffComment[];
}

/** A running session the comments can go to. */
interface DiffCommentSession {
  sessionId: string;
  title: string;
  cli: string;
  /** It works in the repository of the comments. */
  isHere: boolean;
  /** When it was last used, in ms; tells apart two of the same name. */
  at?: number;
  state: 'idle' | 'working' | 'waiting';
}

/** A line of a diff as it is kept: one that is longer than a whole quote may be is cut, and says so. */
const clipLine = (line: string): string => (line.length > CODE_MAX ? `${line.slice(0, CODE_MAX - 1)}…` : line);

/** What is kept of the lines a comment is on. */
function clipCode(lines: readonly string[]): { code: string; more: number } {
  const kept: string[] = [];
  let length = -1;
  for (const line of lines.slice(0, CODE_LINES_MAX).map(clipLine)) {
    length += line.length + 1;
    if (length > CODE_MAX) break;
    kept.push(line);
  }
  return { code: kept.join('\n'), more: lines.length - kept.length };
}

export type { LineRange, DiffComment, SentDiffComment, DiffCommentsRequest, DiffCommentSession };

export { COMMENT_MAX, CODE_LINES_MAX, CODE_MAX, MESSAGE_MAX, COMMENTS_MAX, clipLine, clipCode };
