// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Git's words for what Mercurial calls something else, for the menus and dialog titles of Mercurial. The patterns hold
// to the start of a label (and to "from Stash"), so a branch's name in one is left as it is.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.

const WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^Cherry Pick\b/, 'Graft'],
  [/^Revert\b/, 'Backout'],
  [/^Apply Stash\b/, 'Unshelve and Keep'],
  [/^Pop Stash\b/, 'Unshelve'],
  [/^Drop Stash\b/, 'Delete Shelve'],
  [/^Stash\b/, 'Shelve'],
  [/^Copy Stash\b/, 'Copy Shelve'],
  [/\bfrom Stash\b/, 'from Shelve'],
];

/** A label or a title in Mercurial's words. */
const hgWorded = (text: string): string => WORDS.reduce((done, [pattern, word]) => done.replace(pattern, word), text);

export { hgWorded };
