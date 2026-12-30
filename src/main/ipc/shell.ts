// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The system's own apps: a web address opened in the browser, a folder in the
// file manager, and a viewer panel's file shown selected there. Moved from
// main.js unchanged; register() is called where main.js registered the
// handlers, and main.js's state is read through `get` when a page asks.

import type { Shell } from 'electron';
import type * as FsModule from 'fs';
import type * as PathModule from 'path';
import type { Checked, IpcMainLike } from './handler-types';
import { register as registerPageLog } from './page-log';
import { messageIn, textOr } from '../../common/unknown-values';

export interface ShellDeps {
  log: { info(...args: unknown[]): void; warn(...args: unknown[]): void; error(...args: unknown[]): void };
  shell: Pick<Shell, 'openExternal' | 'openPath' | 'showItemInFolder'>;
  path: Pick<typeof PathModule, 'resolve'>;
  fs: Pick<typeof FsModule, 'existsSync' | 'statSync'>;
  revealFile: Checked<(filePath: unknown, options: { shell: Pick<Shell, 'showItemInFolder'> }) => object>;
}

export function register(ipcMain: IpcMainLike, get: () => ShellDeps): void {
  // The page's own errors, for the log (page-log.ts), are registered with the other small handlers.
  registerPageLog(ipcMain, get);
  ipcMain.handle('open-external', (_event: unknown, url: string) => {
    const { log, shell } = get();
    log.info('[open-external IPC]', url);
    if (/^https?:\/\//i.test(url)) return shell.openExternal(url);
  });

  // Reveal a folder in the OS file manager. Only existing directories, so a
  // renderer value can never launch a file.
  ipcMain.handle('open-path', async (_event: unknown, target: unknown) => {
    const { path, fs, shell } = get();
    try {
      const resolved = path.resolve(textOr(target));
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) return { error: 'Not a folder' };
      const err = await shell.openPath(resolved);
      return err ? { error: err } : { ok: true };
    } catch (err) {
      return { error: messageIn(err) };
    }
  });

  // Show a viewer panel's file selected in the OS file manager.
  ipcMain.handle('reveal-file', (_event: unknown, filePath: unknown) => {
    const { revealFile, shell } = get();
    try {
      return { ok: true, ...revealFile(filePath, { shell }) };
    } catch (err) {
      return { ok: false, error: messageIn(err) };
    }
  });
}
