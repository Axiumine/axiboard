// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of a diff that takes comments: its hunks and lines, each comment under the last of its lines, and on top those
// whose lines are gone. And where the keys take the cursor among them. Nothing of it draws.
import { linesOf, spanOf, type Span } from '@axiboard/shared/diff-comment-anchor';
import { unfinished, type ShownComments } from '@axiboard/shared/diff-comment-list';
import type { KeptComment } from '@axiboard/shared/diff-comment-store';
import { capitalized, countOf, rangeName } from '@axiboard/shared/diff-comment-words';
import type { ParsedDiff } from '@axiboard/shared/git-diff-model';
import { plainText, sourceText } from '../../ui/plain-text';

export interface LineRow {
  readonly kind: 'line';
  readonly key: string;
  readonly hunk: number;
  /** The line's index in the diff, by which a comment is anchored. */
  readonly index: number;
  readonly old: number | null;
  readonly new: number | null;
  readonly sign: '+' | '-' | ' ';
  readonly text: string;
}

export interface CardRow {
  readonly kind: 'card';
  readonly key: string;
  readonly comment: KeptComment;
  /** What of the comment the row is: its name and marks, the code it was about, or its words. */
  readonly part: 'head' | 'code' | 'text';
  readonly isOutdated: boolean;
  readonly text: string;
}

export type CommentRow = LineRow | CardRow | { readonly kind: 'hunk'; readonly key: string; readonly hunk: number; readonly text: string };

const SIGNS = { add: '+', remove: '-', context: ' ', eof: ' ' } as const;

export const lineKey = (index: number): string => `line:${index}`;
export const cardKey = (id: string): string => `card:${id}:0`;

/** One line of a text on as many rows of `width` as it needs, broken at a space where there is one. */
function wrapLine(line: string, width: number): string[] {
  const rows: string[] = [];
  let rest = Array.from(line);
  while (rest.length > width) {
    const space = rest.lastIndexOf(' ', width);
    const at = space > 0 ? space : width;
    rows.push(rest.slice(0, at).join(''));
    rest = rest.slice(space > 0 ? at + 1 : at);
  }
  return [...rows, rest.join('')];
}

export const wrapText = (text: string, width: number): string[] =>
  plainText(text)
    .split('\n')
    .flatMap((line) => wrapLine(line, Math.max(1, width)));

/** The lines of a comment as it kept them. */
export function quoteOf({ code, more }: Pick<KeptComment, 'code' | 'more'>): string[] {
  const lines = code.split('\n').map(sourceText);
  return more ? [...lines, `… ${countOf(more, 'line')} more`] : lines;
}

/** "Line 3 · Outdated · In the prompt of “…”": said in words, not by a colour alone. */
export function headOf(comment: KeptComment, at: Pick<KeptComment, 'old' | 'new'> | null): string {
  const put = comment.put ? `In the prompt of “${plainText(comment.put.title)}”` : '';
  return [capitalized(rangeName(at ?? comment)), unfinished(comment.text, comment.draft), at ? '' : 'Outdated', put].filter(Boolean).join(' · ');
}

function cardRows(comment: KeptComment, at: Pick<KeptComment, 'old' | 'new'> | null, width: number): CardRow[] {
  const parts: [CardRow['part'], string][] = [
    ['head', headOf(comment, at)],
    // In the diff its lines are right above it, unless they are gone.
    ...(at ? [] : quoteOf(comment).map((line): [CardRow['part'], string] => ['code', line])),
    ...wrapText(comment.draft ?? comment.text, width).map((line): [CardRow['part'], string] => ['text', line]),
  ];
  return parts.map(([part, text], row) => ({ kind: 'card', key: `card:${comment.id}:${row}`, comment, part, isOutdated: !at, text }));
}

export function rowsOf(parsed: ParsedDiff, { under, outdated }: ShownComments, width: number): CommentRow[] {
  const rows: CommentRow[] = outdated.flatMap((comment) => cardRows(comment, null, width));
  for (const [at, hunk] of parsed.hunks.entries()) {
    rows.push({ kind: 'hunk', key: `hunk:${hunk.index}`, hunk: at, text: sourceText(hunk.header) });
    for (const line of linesOf(hunk)) {
      rows.push({ kind: 'line', key: lineKey(line.index), hunk: at, index: line.index, old: line.oldLine, new: line.newLine, sign: SIGNS[line.kind], text: sourceText(line.text) });
      rows.push(...(under.get(line.index) ?? []).flatMap((placed) => cardRows(placed.comment, placed.at, width)));
    }
  }
  return rows;
}

const isLine = (row: CommentRow): row is LineRow => row.kind === 'line';

/** The line before or after that of `key`, in the same hunk. */
export function lineBeside(rows: readonly CommentRow[], key: string, by: 1 | -1): LineRow | undefined {
  const at = rows.findIndex((row) => row.key === key);
  const from = rows[at];
  if (from?.kind !== 'line') return undefined;
  const found = (by > 0 ? rows.slice(at + 1) : rows.slice(0, at).toReversed()).find(isLine);
  return found?.hunk === from.hunk ? found : undefined;
}

/** The first line of the hunk before or after the row of `key`. */
export function hunkBeside(rows: readonly CommentRow[], key: string, by: 1 | -1): LineRow | undefined {
  const firsts = rows.filter(isLine).filter((row, at, lines) => lines[at - 1]?.hunk !== row.hunk);
  const here = rows.findIndex((row) => row.key === key);
  return by > 0 ? firsts.find((row) => rows.indexOf(row) > here) : firsts.findLast((row) => rows.indexOf(row) < here);
}

/** The lines picked: from the one Shift was first held on to the one under the cursor. */
export interface Range {
  readonly from: number;
  readonly to: number;
}

/** What a comment would be on with the cursor on a line: the lines picked with it, else that line alone. */
export function spanAt(parsed: ParsedDiff, row: LineRow, range: Range | null): Span | null {
  return spanOf(parsed, range?.to === row.index ? [range.from, range.to] : [row.index]);
}

/** As the desktop's menu names it. */
export const commentLabel = ({ count }: Pick<Span, 'count'>): string => (count === 1 ? 'Comment on Line' : `Comment on Selection (${count} Lines)`);
