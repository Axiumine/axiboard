// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Keys and shortcuts…": every command with its key after the prefix, and another key for the one chosen. A page of
// Settings that lists them asks one with askShortcut too.
import { asKey, COMMANDS, keyOf, sameAs, SHORTCUTS, titleOf, withShortcut } from './commands';
import type { Dialogs } from './contract';
import { keyLabel } from './key-store';
import type { Preferences } from './preferences';

export interface ShortcutAsked {
  readonly id: string;
  readonly prefixKey: string;
  /** For what has no title of its own in commands.ts, as an agent's action. */
  readonly title?: string;
}

/** Asks the key of one command and keeps it; a key that something has already is said, and not taken. */
export async function askShortcut(dialogs: Dialogs, preferences: Preferences, { id, prefixKey, title = titleOf(id) }: ShortcutAsked): Promise<void> {
  const changes = preferences.get(SHORTCUTS);
  const typed = await dialogs.prompt({ title: `Key of "${title}"`, label: `Pressed after ${keyLabel(prefixKey)}: such as s or alt+s. Empty for none.`, initial: keyOf(id, changes) ?? '' });
  if (typed === null) return;
  const text = typed.trim();
  const key = asKey(text);
  if (text && key === null) {
    dialogs.notice(`${text} is no key`, 'error');
    return;
  }
  const same = key === null ? null : sameAs(key);
  if (same !== null) {
    dialogs.notice(same, 'error');
    return;
  }
  const changed = withShortcut(changes, { id, key }, prefixKey);
  if ('taken' in changed) {
    dialogs.notice(`${keyLabel(text.toLowerCase())} is taken: ${changed.taken}`, 'error');
    return;
  }
  preferences.set(SHORTCUTS, changed.changes);
  dialogs.notice(key === null ? `${title}: no key` : `${title}: ${keyLabel(prefixKey)} ${keyLabel(key)}`);
}

/** The list of the commands and their keys; the one chosen is asked another. */
export async function showShortcuts(dialogs: Dialogs, preferences: Preferences, prefixKey: string): Promise<void> {
  const changes = preferences.get(SHORTCUTS);
  const choices = COMMANDS.map(({ id, title, where }) => {
    const key = keyOf(id, changes);
    const pressed = key === null ? 'no key' : `${keyLabel(prefixKey)} ${keyLabel(key)}`;
    return { id, title, detail: where === 'session' ? `in a session · ${pressed}` : pressed };
  });
  const id = await dialogs.pick({ title: 'Keys and shortcuts', choices });
  if (id !== null) await askShortcut(dialogs, preferences, { id, prefixKey });
}
