// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keyboard shortcuts of this computer (Settings › Shortcuts): what the user
// changed from the first keys of src/common/shortcuts/commands.ts, kept in the
// `shortcuts` setting and told to every window as it changes. A combination
// belongs to one command: another takes it only when the user says so. A paired
// device reads and changes them with methods of its own (remote-shortcuts.ts).
import { firstKeys, holderOf, isCommandId, keysFor, readChanges } from '../common/shortcuts/commands';
import type { CommandId, ShortcutChanges } from '../common/shortcuts/commands';
import { isKeys, keysOf, refusal } from '../common/shortcuts/keys';
import type { ShortcutSaved } from '../common/ipc/shortcuts-api';
import type { Shortcuts, ShortcutsDeps } from './shortcuts-store-types';

const SETTING = 'shortcuts';

// This file stays CommonJS: main requires it.
declare const module: { exports: unknown };

/** The changes with `id` on `keys`: kept only when they are not its first ones. */
function changed(changes: ShortcutChanges, id: CommandId, keys: string | null, mac: boolean): ShortcutChanges {
  const others = Object.fromEntries(Object.entries(changes).filter(([other]) => other !== id)) as ShortcutChanges;
  return keys === firstKeys(id, mac) ? others : { ...others, [id]: keys };
}

/** Why `keys` cannot be the command's, or null. Its first ones always can. */
function wrong(id: CommandId, keys: unknown, mac: boolean): string | null {
  if (keys === null || (typeof keys === 'string' && keys === firstKeys(id, mac))) return null;
  return isKeys(keys) ? refusal(keys, mac) : 'This is not a combination of keys.';
}

function createShortcuts({ getSetting, setSetting, emit, mac }: ShortcutsDeps): Shortcuts {
  /** The page recording a shortcut: its presses are read, not run. */
  let recording: unknown = null;
  /** Kept in memory: every press in every page is compared with them. */
  let known: ShortcutChanges | null = null;
  const changes = (): ShortcutChanges => (known ??= readChanges(getSetting(SETTING)));

  function save(next: ShortcutChanges): { ok: true } {
    known = next;
    setSetting(SETTING, next);
    emit('shortcuts-changed', next);
    return { ok: true };
  }

  /** `keys`: a combination, null for none, undefined for the command's first ones. */
  function set(id: unknown, keys: unknown, take: unknown): ShortcutSaved {
    if (!isCommandId(id)) return { ok: false, error: 'Axiboard has no such command.' };
    const given: unknown = keys === undefined ? firstKeys(id, mac) : keys;
    const error = wrong(id, given, mac);
    if (error) return { ok: false, error };
    const wanted = typeof given === 'string' ? given : null; // no error: a combination, or none
    const free = changed(changes(), id, null, mac);
    const holder = wanted === null ? null : holderOf(wanted, { ...free, [id]: null }, mac);
    if (holder && take !== true) return { ok: false, usedBy: holder };
    return save(changed(holder ? changed(free, holder, null, mac) : free, id, wanted, mac));
  }

  return {
    changes,
    set,
    reset: () => save({}),
    register(ipcMain) {
      ipcMain.handle('get-shortcuts', () => changes());
      ipcMain.handle('set-shortcut', (_event: unknown, id: unknown, keys: unknown, take: unknown) => set(id, keys, take));
      ipcMain.handle('reset-shortcuts', () => save({}));
      ipcMain.handle('pause-shortcuts', ({ sender }: { sender: unknown }, on: unknown) => {
        if (on === true) recording = sender;
        else if (recording === sender) recording = null;
      });
    },
    isFor(id, press, page) {
      const keys = keysOf(press);
      return keys !== null && page !== recording && keysFor(id, changes(), mac) === keys;
    },
  };
}

module.exports = { createShortcuts };
