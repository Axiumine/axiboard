// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A key asked by its name: the key after the prefix of an agent's action (views/agents), and the prefix itself.
// Settings › Shortcuts records the keys of the commands as they are pressed (views/shortcuts).
import { asKey, keyOf, sameAs, SHORTCUTS, titleOf, withShortcut } from './commands';
import type { Dialogs } from './contract';
import { keyLabel } from './key-store';
import type { Preferences } from './preferences';
import { asPrefix, chosenText, PREFIX, prefixRefusal } from './prefix';

export interface ShortcutAsked {
  readonly id: string;
  readonly prefixKey: string;
  /** For what has no title of its own in commands.ts, as an agent's action. */
  readonly title?: string;
}

/** Asks the key of one command and keeps it; a key that something has already is said, and not taken. */
export async function askShortcut(dialogs: Dialogs, preferences: Preferences, { id, prefixKey, title = titleOf(id) }: ShortcutAsked): Promise<void> {
  const changes = preferences.get(SHORTCUTS);
  const typed = await dialogs.prompt({ title: `Key of "${title}"`, verb: 'set', label: `Pressed after ${keyLabel(prefixKey)}: such as s or alt+s. Empty for none.`, initial: keyOf(id, changes) ?? '' });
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

/** Asks the prefix key and keeps it. `outerKey` is the one of the tmux around the program (host.ts). */
export async function askPrefix(dialogs: Dialogs, preferences: Preferences, outerKey?: string | null): Promise<void> {
  const typed = (await dialogs.prompt({ title: 'Prefix key', verb: 'set', label: 'ctrl or alt with one key, such as ctrl+] or ctrl+a', initial: preferences.get(PREFIX) }))?.trim();
  if (!typed) return;
  const key = asPrefix(typed);
  if (key === null) {
    dialogs.notice(prefixRefusal(typed.toLowerCase()) ?? `${typed} cannot be the prefix`, 'error');
    return;
  }
  preferences.set(PREFIX, key);
  dialogs.notice(chosenText(key, outerKey));
}
