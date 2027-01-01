// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A unified diff of several files, one piece for each: OpenTUI draws one file at a time.

export interface FileDiffPart {
  /** The file the piece is about; '' when the diff does not say. */
  readonly path: string;
  readonly diff: string;
}

const pathOf = (part: string): string => {
  const named = /^\+\+\+ (?:b\/)?([^\t\n]+)/m.exec(part)?.[1];
  if (named && named !== '/dev/null') return named;
  const old = /^--- (?:a\/)?([^\t\n]+)/m.exec(part)?.[1];
  if (old && old !== '/dev/null') return old;
  return /^diff --git a\/.+ b\/(.+)$/m.exec(part)?.[1] ?? '';
};

/** What the engine puts at the end of a diff it cut (src/main/git.ts, hg-diff.ts). */
export const CUT_MARK = '\n\n… diff truncated by Axiboard …';

export const isCut = (diff: string): boolean => diff.includes(CUT_MARK);

const count = (lines: readonly string[], sign: string): number => lines.filter((line) => line.startsWith(' ') || line.startsWith(sign)).length;

/** A diff cut in the middle of a hunk, made whole: its last line is gone, and the hunk says how many lines it has left. */
function mended(diff: string): string {
  const at = diff.indexOf(CUT_MARK);
  if (at < 0) return diff;
  const lines = diff.slice(0, at).split('\n').slice(0, -1);
  const head = lines.findLastIndex((line) => line.startsWith('@@ '));
  const body = lines.slice(head + 1);
  if (head < 0 || !body.length) return `${lines.slice(0, head < 0 ? lines.length : head).join('\n')}\n`;
  // '@@ -1,9 +1,9 @@ context': the ranges are the second and third words.
  const startOf = (range: string | undefined): string => String(range).slice(1).split(',', 1).join('');
  const counted = (line: string): string => {
    const [, from, to, ...rest] = line.split(' ');
    return `@@ -${startOf(from)},${count(body, '-')} +${startOf(to)},${count(body, '+')} ${rest.join(' ')}`;
  };
  return `${lines.map((line, index) => (index === head ? counted(line) : line)).join('\n')}\n`;
}

/** More lines than these are not drawn: the terminal would be slow. */
export const MOST_LINES = 5000;

/** What of a diff is drawn, and the words that say it was cut, by the engine or here; null when it is whole. */
export function cutDiff(diff: string): { readonly shown: string; readonly word: string | null } {
  const lines = diff.split('\n');
  if (lines.length <= MOST_LINES) return { shown: diff, word: isCut(diff) ? 'The diff is too long to show: its end is cut.' : null };
  return { shown: `${lines.slice(0, MOST_LINES).join('\n')}${CUT_MARK}\n`, word: `The diff is large: only its first ${MOST_LINES} lines are shown.` };
}

export function splitDiff(diff: string): FileDiffPart[] {
  if (!diff.trim()) return [];
  const starts = /^diff --git /m.test(diff) ? /^(?=diff --git )/m : /^(?=--- [^\n]*\n\+\+\+ )/m;
  return diff
    .split(starts)
    .filter((part) => part.trim())
    .map((part) => ({ path: pathOf(part), diff: mended(part) }));
}
