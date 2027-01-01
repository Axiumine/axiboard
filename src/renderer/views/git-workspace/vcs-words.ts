// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus and dialog titles of the Mercurial tab in Mercurial's words (shared/src/vcs-words.ts).
import type { MenuEntry } from '../../ui/menu-model';
import { hgWorded as worded } from '../../../../shared/src/vcs-words';

const onHg = (): boolean => document.documentElement.dataset['vcs'] === 'hg';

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
