// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of shortcuts-store.ts, which stays CommonJS for main.ts to require
// (an export there would make esbuild treat it as an ES module).
import type { ShortcutSaved } from '../common/ipc/shortcuts-api';
import type { CommandId, ShortcutChanges } from '../common/shortcuts/commands';
import type { Press } from '../common/shortcuts/keys';
import type { IpcMainLike } from './ipc/handler-types';

export interface ShortcutsDeps {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => unknown;
  emit: (channel: string, ...args: unknown[]) => unknown;
  mac: boolean;
}

export interface Shortcuts {
  /** What the user changed from the first keys. */
  changes: () => ShortcutChanges;
  /** `keys`: a combination, null for none, undefined for the command's first ones; `take` takes them from the command that has them. */
  set: (id: unknown, keys: unknown, take: unknown) => ShortcutSaved;
  /** Every command back to its first keys. */
  reset: () => { ok: true };
  register(ipcMain: Pick<IpcMainLike, 'handle'>): void;
  /** Whether a press in `page` is the command's, as its keys are now. */
  isFor: (id: CommandId, press: Press, page: unknown) => boolean;
}

export interface ShortcutsModule {
  createShortcuts: (deps: ShortcutsDeps) => Shortcuts;
}
