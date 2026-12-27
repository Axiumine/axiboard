// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keyboard shortcuts as this page knows them: the first keys of
// src/common/shortcuts/commands.ts with the user's changes, which the main
// process keeps (src/main/shortcuts-store.ts) and sends as they change. Whoever
// listens to the keyboard asks here which command a press is; the KeymapService
// (app/keymap/keymap.ts) says where each one listens.
import { bindingsFor, keysFor, readChanges } from '../../../common/shortcuts/commands';
import type { CommandId, ShortcutChanges } from '../../../common/shortcuts/commands';
import { keysOf, showKeys } from '../../../common/shortcuts/keys';
import { ObservableValue } from '../../state/observable';
import { platformIsMac } from '../../terminal/platform';

/** What the user changed from the first keys. */
export const shortcutChanges = new ObservableValue<ShortcutChanges>({});
let recording = false;

/** The dialogs of the app: a shortcut does nothing under one. */
export const DIALOGS = '.quick-open-overlay, .add-project-overlay, .new-session-overlay, .genui-overlay, .gg-cmp-overlay, .web-page-overlay';

/** The keys a command has now, or null. */
export const keysNow = (id: CommandId): string | null => keysFor(id, shortcutChanges.get(), platformIsMac());

/** The command a press is for, or null. */
export function commandOf(event: KeyboardEvent): CommandId | null {
  // Most presses are typing, in a terminal too: F keys aside, a shortcut holds more than Shift.
  if (recording || !(event.metaKey || event.ctrlKey || event.altKey || /^F\d/.test(event.key))) return null;
  const keys = keysOf(event);
  return keys ? (bindingsFor(shortcutChanges.get(), platformIsMac()).get(keys) ?? null) : null;
}

export const isShortcut = (id: CommandId, event: KeyboardEvent): boolean => commandOf(event) === id;

/** The session a press goes to: -1 the one before, 1 the one after, 0 neither. */
export function sessionStep(event: KeyboardEvent): -1 | 0 | 1 {
  const command = commandOf(event);
  if (command === 'previous-session') return -1;
  return command === 'next-session' ? 1 : 0;
}

/** Gives `show` the command's keys for the end of a button's title (' (⇧⌘K)', nothing when it has none), now and as they change. */
export function followKeys(id: CommandId, show: (keys: string) => void): void {
  const tell = (): void => {
    const keys = keysNow(id);
    show(keys ? ` (${showKeys(keys, platformIsMac())})` : '');
  };
  tell();
  shortcutChanges.subscribe(tell);
}

/** Settings records a shortcut: until it is done no press runs a command, the main process's included. */
export function pauseShortcuts(on: boolean): void {
  recording = on;
  void window.api.pauseShortcuts(on);
}

/** The user's shortcuts, now and as they change. */
export async function startShortcuts(): Promise<void> {
  const { api } = window;
  pauseShortcuts(false);
  api.onShortcutsChanged((changes) => {
    shortcutChanges.set(readChanges(changes));
  });
  try {
    shortcutChanges.set(readChanges(await api.getShortcuts()));
  } catch {
    /* the first keys */
  }
}
