// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a text differs in from the one it is measured from: the changes, the mark of each line as the desktop's editor
// has them (new, edited, lines removed), going from one to the next, and taking one back. Nothing of it draws.
import { parseUnifiedDiff } from '@axiboard/shared/git-diff-model';
import { lineDiff } from '@axiboard/shared/git-line-diff';
import { alignLines } from '@axiboard/shared/change-marks';

/** One run of lines that differs, by the line each side starts at, from 0. */
export interface Change {
  /** In the text; for lines that were only removed, the line they stood before. */
  readonly from: number;
  readonly count: number;
  readonly baseFrom: number;
  readonly baseCount: number;
}

export type Mark = 'added' | 'changed' | 'removed';

const startOf = (line: number, count: number): number => (count ? line - 1 : line);

/**
 * What `text` can be measured from. A staged copy in another encoding, read as UTF-8, has marks for its bytes: taking a
 * change back would write them into the file, so the text is then measured from itself.
 */
export const measurable = (base: string, text: string): string => (base.includes('\uFFFD') && !text.includes('\uFFFD') ? text : base);

/** The changes from `base` to `text`; null when there are too many to tell. */
export function changesBetween(base: string, text: string): Change[] | null {
  const lines = lineDiff(base, text, 0);
  if (lines.some((line) => line.kind === 'meta')) return null;
  const { hunks } = parseUnifiedDiff(lines.map((line) => line.text).join('\n'));
  return hunks.map(({ oldStart, oldCount, newStart, newCount }) => ({ from: startOf(newStart, newCount), count: newCount, baseFrom: startOf(oldStart, oldCount), baseCount: oldCount }));
}

/** The lines of the base a change replaced. */
export const oldLines = (base: string, { baseFrom, baseCount }: Change): string[] => base.split('\n').slice(baseFrom, baseFrom + baseCount);

/** Marks the lines of one change: which are new, which edited, and where some are gone. */
function markChange(marks: Map<number, Mark>, before: readonly string[], lines: readonly string[], change: Change): void {
  const { from, count } = change;
  const after = lines.slice(from, from + count);
  const removed = (line: number): void => {
    const at = Math.min(line, lines.length - 1);
    if (!marks.has(at)) marks.set(at, 'removed');
  };
  let next = 0;
  for (const [j, i] of alignLines(before, after).entries()) {
    if (i < 0) {
      marks.set(from + j, 'added');
      continue;
    }
    if (i > next) removed(from + j);
    next = i + 1;
    if (before[i] !== after[j]) marks.set(from + j, 'changed');
  }
  if (next < before.length) removed(from + count);
}

/** The mark of each line of `text` that has one, by its number from 0. */
export function marksOf(base: string, text: string, changes: readonly Change[]): Map<number, Mark> {
  const marks = new Map<number, Mark>();
  const lines = text.split('\n');
  for (const change of changes) markChange(marks, oldLines(base, change), lines, change);
  return marks;
}

/** The line of the text a change is gone to at: its first, or the one its removed lines stood before. */
const lineOfChange = (change: Change, lines: number): number => Math.min(change.from, lines - 1);

/** The change the line is in, or that removed lines before it. */
export const changeAt = (changes: readonly Change[], line: number, lines: number): Change | undefined => changes.find((change) => (change.count ? line >= change.from && line < change.from + change.count : line === lineOfChange(change, lines)));

/** The next change after the line, or the one before it, around the end. */
export function stepChange(changes: readonly Change[], line: number, direction: 1 | -1, lines: number): Change | undefined {
  if (direction > 0) return changes.find((change) => lineOfChange(change, lines) > line) ?? changes[0];
  return changes.findLast((change) => lineOfChange(change, lines) < line) ?? changes.at(-1);
}

/** The text with the change taken back to the base's lines. */
export function reverted(base: string, text: string, change: Change): string {
  const lines = text.split('\n');
  lines.splice(change.from, change.count, ...oldLines(base, change));
  return lines.join('\n');
}
