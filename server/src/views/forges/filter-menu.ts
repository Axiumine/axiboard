// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus of the filters over a list of issues: which one, then one of its choices. And the labels and the words to
// search for, asked the same way of GitHub and of GitLab.
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { pickMany } from './dialogs';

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

/** The labels of a read: the names of the first page, or of those asked for, and how many there are in all. */
export type ReadLabels = (query: { query?: string }) => Promise<{ readonly names: string[]; readonly total: number }>;

/** The labels there are; past the first page a name is asked and searched. null when left. */
export async function labelNames(dialogs: Dialogs, read: ReadLabels): Promise<string[] | null> {
  const first = await read({});
  const more = first.total > first.names.length;
  const typed = more ? await dialogs.prompt({ title: 'Labels', label: 'Type a name, or nothing for the first ones', verb: 'find' }) : '';
  if (typed === null) return null;
  const wanted = typed.trim();
  return wanted ? (await read({ query: wanted })).names : first.names;
}

/** Several of the labels, the chosen ones marked; null when left. */
export async function pickLabels(dialogs: Dialogs, names: readonly string[], chosen: readonly string[]): Promise<string[] | null> {
  const picked = await pickMany(
    dialogs,
    'Labels',
    names.map((name) => ({ id: name, title: plainText(name) })),
    chosen,
  );
  return picked && [...picked];
}

interface SearchAsked {
  readonly label: string;
  readonly initial: string;
  /** Whether the forge takes such a search. */
  readonly valid: (search: string) => boolean;
}

/** The words to search for, trimmed; null when left, or for a search the forge does not take, which is said. */
export async function askSearch(dialogs: Dialogs, { label, initial, valid }: SearchAsked): Promise<string | null> {
  const typed = await dialogs.prompt({ title: 'Search issues', verb: 'find', label, initial });
  if (typed === null) return null;
  const search = typed.trim();
  if (valid(search)) return search;
  dialogs.notice('That search is too long, or holds characters it cannot.', 'error');
  return null;
}
