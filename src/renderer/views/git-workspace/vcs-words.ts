// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Git's words for what Mercurial calls something else, for the menus and dialog titles of the Mercurial tab. The
// patterns hold to the start of a label (and to "from Stash"), so a branch's name in one is left as it is.
import type { MenuEntry } from '../../ui/menu-model';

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

const onHg = (): boolean => document.documentElement.dataset['vcs'] === 'hg';

const worded = (text: string): string => WORDS.reduce((done, [pattern, word]) => done.replace(pattern, word), text);

/** The options of a dialog, its title and main button in Mercurial's words while its tab is on screen. */
export function hgDialog<O extends { title: string; primaryLabel?: string }>(options: O): O {
  if (!onHg()) return options;
  const label = options.primaryLabel === undefined ? {} : { primaryLabel: worded(options.primaryLabel) };
  return { ...options, ...label, title: worded(options.title) };
}

/** A menu's entries, their labels in Mercurial's words while its tab is on screen. */
export function hgMenu(items: readonly MenuEntry[]): readonly MenuEntry[] {
  if (!onHg()) return items;
  return items.map((item) => (item && 'label' in item && typeof item.label === 'string' ? { ...item, label: worded(item.label) } : item));
}
