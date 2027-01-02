// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A unified diff of several files, one piece for each: OpenTUI draws one file at a time.

export interface FileDiffPart {
  /** The file the piece is about; '' when the diff does not say. */
  readonly path: string;
  readonly diff: string;
}

/** An escape of a quoted name: a byte written as \ooo, a letter for a control character, or a character as it is. */
const ESCAPE = /(\\(?:[0-7]{3}|.))/;

/** Git's letters for the control characters, as C writes them. */
const CONTROLS: ReadonlyMap<string, string> = new Map([
  ['a', '\u0007'],
  ['b', '\b'],
  ['t', '\t'],
  ['n', '\n'],
  ['v', '\v'],
  ['f', '\f'],
  ['r', '\r'],
]);

/** The bytes of a piece of a quoted name split at its escapes: the odd pieces are the escapes. */
function bytesOf(piece: string, index: number): Buffer {
  if (index % 2 === 0) return Buffer.from(piece);
  const written = piece.slice(1);
  return written.length === 3 ? Buffer.from([Number.parseInt(written, 8)]) : Buffer.from(CONTROLS.get(written) ?? written);
}

/** A name git put in quotes (core.quotePath), with its bytes outside ASCII written as \ooo. */
const unquoted = (name: string): string =>
  name.startsWith('"') && name.endsWith('"')
    ? Buffer.concat(
        name
          .slice(1, -1)
          .split(ESCAPE)
          .map((piece, index) => bytesOf(piece, index)),
      ).toString('utf8')
    : name;

/** The name a `+++` or `---` line gives, without the side git puts before it; '' without the line. */
function nameIn(part: string, line: RegExp, side: string): string {
  const name = unquoted(line.exec(part)?.[1] ?? '');
  return name.startsWith(side) ? name.slice(side.length) : name;
}

/** The new name on the `diff --git` line, which is all a binary file or a changed mode says; each name may be quoted. */
function headName(part: string): string {
  const names = /^diff --git (.+)$/m.exec(part)?.[1] ?? '';
  const quoted = names.endsWith('"');
  const at = names.lastIndexOf(quoted ? ' "b/' : ' b/');
  return at < 0 ? '' : unquoted(names.slice(at + 1)).slice(2);
}

const pathOf = (part: string): string => {
  const named = nameIn(part, /^\+\+\+ ([^\t\n]+)/m, 'b/');
  if (named && named !== '/dev/null') return named;
  const old = nameIn(part, /^--- ([^\t\n]+)/m, 'a/');
  if (old && old !== '/dev/null') return old;
  return headName(part) || unquoted(/^diff --(?:cc|combined) (.+)$/m.exec(part)?.[1] ?? '');
};

/** Of a file in conflict: git's diff of two sides at once, which has a column of signs for each. */
export const isCombined = (diff: string): boolean => /^diff --(?:cc|combined) /m.test(diff);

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

/** A hunk's head: where the lines of the old file and of the new one begin, and how many follow it. */
const HUNK = /^@@ -([\d,]+) \+([\d,]+) @@/;

/** How many lines a range of the head says: one where it says no number. */
const counted = (range = ''): number => Number(range.split(',')[1] ?? 1);

function announced(line: string): { readonly old: number; readonly now: number } {
  const head = HUNK.exec(line);
  return head ? { old: counted(head[1]), now: counted(head[2]) } : { old: 0, now: 0 };
}

/**
 * The files of a diff with no `diff --git` line: one starts at "--- " before "+++ ", outside the lines a hunk says it
 * has. Among those the two are lines of the file, as "-- a" taken out and "++ b" put in.
 */
function plainParts(diff: string): string[] {
  const lines = diff.split('\n');
  const parts: string[] = [];
  let from = 0;
  let left = announced('');
  for (const [at, line] of lines.entries()) {
    if (left.old > 0 || left.now > 0) left = { old: left.old - Number(!/^[+\\]/.test(line)), now: left.now - Number(!/^[-\\]/.test(line)) };
    else if (at > 0 && line.startsWith('--- ') && lines[at + 1]?.startsWith('+++ ')) {
      parts.push(`${lines.slice(from, at).join('\n')}\n`);
      from = at;
    } else left = announced(line);
  }
  return [...parts, lines.slice(from).join('\n')];
}

export function splitDiff(diff: string): FileDiffPart[] {
  if (!diff.trim()) return [];
  const parts = /^diff --(?:git|cc|combined) /m.test(diff) ? diff.split(/^(?=diff --(?:git|cc|combined) )/m) : plainParts(diff);
  return parts.filter((part) => part.trim()).map((part) => ({ path: pathOf(part), diff: mended(part) }));
}
