// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull request the user asked to see before the Pull Requests view was open (a row of the project's Overview): the view
// opens its row and brings it in sight. The row that was pressed may be old, so the view reads its list again, and says so
// when the pull request is not open any more, or why when it could not be read. It is forgotten once the view is left.
import { Wanted } from '../git-workspace/wanted';

interface WantedPr {
  number: number;
  /** It is not open any more: what the user pressed shows an old state. */
  onGone: () => void;
}

const wanted = new Wanted<WantedPr & { isInSight: boolean; isSeen: boolean }>();

/** Ask the view of the folder at `path` to show this pull request once it is on screen. */
export function wantPr(projectId: string, path: string, pr: WantedPr): void {
  wanted.want(projectId, path, { ...pr, isInSight: false, isSeen: false });
}

/** The view's list, and what it does with it. */
interface PrRows {
  /** The open ones, as they are known now; `truncated` when they are too many to have them all. Null when they were never read. */
  open: { items: readonly { number: number }[]; truncated: boolean } | null;
  /** Opens its row and brings it in sight, whatever the list was narrowed to. */
  show: (number: number) => void;
  say: (text: string) => void;
}

/** Whether the list was read since it was asked for, which has the last word: true, or why it could not be. */
type WasRead = boolean | { error: string | null };

type Wish = WantedPr & { isInSight: boolean };

/** What to say once the list was read again, or could not be. */
function lastWord({ number }: Wish, open: NonNullable<PrRows['open']>, wasRead: true | { error: string | null }): string {
  if (wasRead !== true) return `#${number} may have changed, as the pull requests could not be read again. ${wasRead.error ?? ''}`.trim();
  return open.truncated ? `#${number} is not among the pull requests listed here.` : `#${number} is no longer open.`;
}

/** Brings it in sight when it is in the list; false when it is not. */
function showIn(pr: Wish, { open, show }: PrRows): boolean {
  if (!open?.items.some(({ number }) => number === pr.number)) return false;
  // Once: the user may have moved on in the list while it was read again.
  if (!pr.isInSight) show(pr.number);
  pr.isInSight = true;
  return true;
}

/** What the view does with it, and what it says of a list that was read since. */
function answer(pr: Wish, wasRead: WasRead, rows: PrRows): void {
  const isListed = showIn(pr, rows);
  // A list that was never read says why in its place.
  if (!wasRead || !rows.open || (wasRead === true && isListed)) return;
  rows.say(lastWord(pr, rows.open, wasRead));
  if (wasRead === true) pr.onGone();
}

/** Shows the one wanted there, if any: true while there is one. `rows` is null while the view is not on screen. */
export function showWantedPr(projectId: string, path: string, wasRead: WasRead, rows: PrRows | null): boolean {
  const pr = wanted.of(projectId, path);
  if (!pr) return false;
  // Its list came, or the view was left before that.
  if (rows ? wasRead : pr.isSeen) wanted.drop(projectId, path);
  if (!rows) return false;
  pr.isSeen = true;
  answer(pr, wasRead, rows);
  return true;
}
