// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus and the dialog titles of the Mercurial tab in Mercurial's words (shared/src/hg-words.ts).
import { hgWords } from '../../../../shared/src/hg-words';
import type { MenuEntry } from '../../ui/menu-model';

const onHg = (): boolean => document.documentElement.dataset['vcs'] === 'hg';

/** The options of a dialog, its title and main button in Mercurial's words while its tab is on screen. */
export function hgDialog<O extends { title: string; primaryLabel?: string }>(options: O): O {
  if (!onHg()) return options;
  const label = options.primaryLabel === undefined ? {} : { primaryLabel: hgWords(options.primaryLabel) };
  return { ...options, ...label, title: hgWords(options.title) };
}

/** A menu's entries, their labels in Mercurial's words while its tab is on screen. */
export function hgMenu(items: readonly MenuEntry[]): readonly MenuEntry[] {
  if (!onHg()) return items;
  return items.map((item) => (item && 'label' in item && typeof item.label === 'string' ? { ...item, label: hgWords(item.label) } : item));
}
