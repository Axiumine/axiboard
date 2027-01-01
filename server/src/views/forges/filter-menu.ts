// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus of the filters over a list of issues: which one, then one of its choices.
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';

/** One of the menus over the list, with what it narrows by now. */
export interface Menu<Key extends string> {
  readonly key: Key;
  readonly title: string;
  readonly now: string;
}

/** Asks which menu, or "Clear filter" where there is something to clear; null when left. */
export async function pickMenu<Key extends string>(dialogs: Dialogs, menus: readonly Menu<Key>[], clearable: boolean): Promise<Key | 'clear' | null> {
  const rows = menus.map(({ key, title, now }) => ({ id: key, title, ...(now ? { detail: plainText(now) } : {}) }));
  const chosen = await dialogs.pick({ title: 'Filter', choices: [...rows, ...(clearable ? [{ id: 'clear', title: 'Clear filter' }] : [])] });
  if (chosen === 'clear') return 'clear';
  return menus.find(({ key }) => key === chosen)?.key ?? null;
}

/** One value of a menu, the current one first under the cursor; null when left. */
export function pickValue(dialogs: Dialogs, title: string, entries: readonly { value: string; label: string }[], current: string): Promise<string | null> {
  return dialogs.pick({ title, choices: entries.map(({ value, label }) => ({ id: value, title: plainText(label) })), initial: current });
}
