// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Unsaved edits (file-drafts.js): what an editor holds and has not saved is
// written as it is typed (synchronously, so a window that closes writes its
// last keys before it goes), read back, dropped, and listed; every other
// window with the same file open follows. Moved from main.js unchanged, with
// tellOtherWindows, which only these handlers used; register() is called
// where main.js registered the handlers, and main.js's state is read through
// `get` when an editor asks.

import type { BrowserWindow, WebContents } from 'electron';
import type { IpcMainLike } from './handler-types';

interface SyncEvent {
  sender: WebContents;
  returnValue: unknown;
}

interface Draft {
  content?: unknown;
  base?: unknown;
  /** The text of the others it was written on, which Axiboard Server says: its windows tell one that did not see theirs. */
  over?: unknown;
}

export interface DraftsDeps {
  drafts: {
    get(filePath: unknown): unknown;
    set(filePath: unknown, draft: Draft): { ok?: boolean; error?: string };
    remove(filePath: unknown): void;
    list(): unknown;
  };
  BrowserWindow: Pick<typeof BrowserWindow, 'getAllWindows'>;
  log: { warn(...args: unknown[]): void };
  /** A file's unsaved text was kept or dropped, for who is not a window (remote-drafts.ts). */
  changed: (filePath: unknown, state: 'dirty' | 'clean') => void;
}

export function register(ipcMain: IpcMainLike, get: () => DraftsDeps): void {
  function tellOtherWindows(sender: WebContents, change: { filePath: unknown; state: 'dirty' | 'clean'; content?: unknown; base?: unknown }) {
    const { BrowserWindow, changed } = get();
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && win.webContents !== sender) win.webContents.send('draft-changed', change);
    }
    changed(change.filePath, change.state);
  }

  ipcMain.on('draft-get', (event: SyncEvent, filePath: unknown) => {
    event.returnValue = get().drafts.get(filePath);
  });

  const overOf = (given: { over?: unknown } | null | undefined): object => (given?.over === undefined ? {} : { over: given.over });

  ipcMain.on('draft-set', (event: SyncEvent, filePath: unknown, draft: Draft) => {
    const { drafts, log } = get();
    const result = drafts.set(filePath, draft);
    if (result.ok) tellOtherWindows(event.sender, { filePath, state: 'dirty', content: draft.content, base: draft.base, ...overOf(draft) });
    else log.warn(`[drafts] could not keep unsaved changes: ${result.error}`);
    event.returnValue = result;
  });

  // `change.content` is the text the file has now: saved, or the edits dropped.
  ipcMain.on('draft-remove', (event: SyncEvent, filePath: unknown, change: { content?: unknown; over?: unknown } | null | undefined) => {
    get().drafts.remove(filePath);
    tellOtherWindows(event.sender, { filePath, state: 'clean', content: change?.content, ...overOf(change) });
    event.returnValue = true;
  });

  ipcMain.handle('list-drafts', () => get().drafts.list());
}
