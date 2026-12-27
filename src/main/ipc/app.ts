// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's IPC handlers: the clipboard, the unsaved-changes question, the
// plans, the stats and the CLIs' usage, the memories, the opened files, the
// app's version, the licences and the updater. Moved from main.js unchanged.
// register() is called where main.js registered the first of them; main.js's
// state is read through `ctx`'s getters when a window or a phone asks (its
// lets where the handler reads or sets them). The plans, the usage, the
// memories and the opened files are in the app-*.ts modules.

import type { IpcMainInvokeEvent, MessageBoxOptions } from 'electron';
import { registerMemories } from './app-memories';
import { registerOpenedFiles } from './app-opened-files';
import { registerPlans } from './app-plans';
import type { AppDeps } from './app-types';
import { registerUsage } from './app-usage';
import type { IpcMainLike } from './handler-types';

export type { AppDeps } from './app-types';

/** Save, Don't Save or Cancel, asked over the window that asked. */
async function confirmUnsaved(ctx: AppDeps, event: IpcMainInvokeEvent | null | undefined, fileName: unknown): Promise<string> {
  const { BrowserWindow, dialog } = ctx;
  const sender = event?.sender ? BrowserWindow.fromWebContents(event.sender) : null;
  const win = sender && !sender.isDestroyed() ? sender : ctx.mainWindow;
  const name = typeof fileName === 'string' && fileName ? fileName : 'this file';
  const options: MessageBoxOptions = {
    type: 'warning',
    message: `Do you want to save the changes you made to ${name}?`,
    detail: 'Your changes will be lost if you don\'t save them.',
    buttons: ['Save', 'Don\'t Save', 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  };
  const { response } = win && !win.isDestroyed() ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
  return ['save', 'discard', 'cancel'][response] || 'cancel';
}

export function register(ipcMain: IpcMainLike, ctx: AppDeps): void {
  // --- IPC: clipboard write ---
  // The renderer's navigator.clipboard.writeText is gated on focus/user-activation and
  // is flaky-to-dead on Linux/Wayland (Ozone). The main-process clipboard has no such
  // strings attached, so all terminal copies go through here.
  ipcMain.handle('clipboard-write-text', (_event: unknown, text: unknown) => {
    const { clipboard } = ctx;
    if (typeof text === 'string') clipboard.writeText(text);
  });

  // An editor with unsaved changes is about to show another file or close.
  ipcMain.handle('confirm-unsaved-changes', (event: IpcMainInvokeEvent | null | undefined, fileName: unknown) => confirmUnsaved(ctx, event, fileName));

  registerPlans(ipcMain, ctx);
  registerUsage(ipcMain, ctx);
  registerMemories(ipcMain, ctx);
  registerOpenedFiles(ipcMain, ctx);

  // --- IPC: app version ---
  ipcMain.handle('get-app-version', () => ctx.app.getVersion());

  ipcMain.handle('license-documents-list', () => ctx.licenseDocuments.list());

  ipcMain.handle('license-documents-read', (_event: unknown, id: string) => ctx.licenseDocuments.read(id));

  ipcMain.handle('license-documents-open', (_event: unknown, id: string) => ctx.licenseDocuments.open(id));

  // --- IPC: the app's own updates (app-updates.ts) ---
  ipcMain.handle('updater-state', () => ctx.appUpdates.state);
  ipcMain.handle('updater-check', () => ctx.appUpdates.check());
  ipcMain.handle('updater-download', () => ctx.appUpdates.download());
  ipcMain.handle('updater-install', (_event: unknown, asked?: unknown) => ctx.appUpdates.install(asked === true));
}
