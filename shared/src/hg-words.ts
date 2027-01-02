// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Git's words for what Mercurial calls something else, for the menus and the forms of a Mercurial repository. The
// patterns hold to the start of a label (and to "from Stash"), so a branch's name in one is left as it is.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.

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

/** A label in Mercurial's words. */
const hgWords = (text: string): string => WORDS.reduce((done, [pattern, word]) => done.replace(pattern, word), text);

export { hgWords };
