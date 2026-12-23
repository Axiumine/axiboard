// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull request the user asked to see before the Pull Requests view was open (a row of the project's Overview): the view
// opens its row and brings it in sight. The row that was pressed may be old, so the view reads its list again, and says so
// when the pull request is not open any more.

interface WantedPr {
  number: number;
  /** It is not open any more: what the user pressed shows an old state. */
  onGone: () => void;
}

const wanted = new Map<string, WantedPr & { isInSight: boolean }>();

const keyOf = (projectId: string, path: string): string => `${projectId}\n${path}`;

/** Ask the view of the folder at `path` to show this pull request once it is on screen. */
export function wantPr(projectId: string, path: string, pr: WantedPr): void {
  wanted.set(keyOf(projectId, path), { ...pr, isInSight: false });
}

/** The view's list, and what it does with it. */
interface PrRows {
  /** The open ones, as they are known now; `truncated` when they are too many to have them all. */
  open: { items: readonly { number: number }[]; truncated: boolean };
  /** Opens its row and brings it in sight, whatever the list was narrowed to. */
  show(number: number): void;
  say(text: string): void;
}

/** Shows the one wanted there, if any: true while there is one. `isRead` is for a list read since it was asked for, which has the last word. */
export function showWantedPr(projectId: string, path: string, isRead: boolean, rows: PrRows): boolean {
  const key = keyOf(projectId, path);
  const pr = wanted.get(key);
  if (!pr) return false;
  if (isRead) wanted.delete(key);
  if (rows.open.items.some(({ number }) => number === pr.number)) {
    // Once: the user may have moved on in the list while it was read again.
    if (!pr.isInSight) rows.show(pr.number);
    pr.isInSight = true;
  } else if (isRead) {
    rows.say(rows.open.truncated ? `#${pr.number} is not among the pull requests listed here.` : `#${pr.number} is no longer open.`);
    pr.onGone();
  }
  return true;
}
