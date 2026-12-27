// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Settings › Voice asks of the local model (local-model/setup.ts). For the
// pages of the app alone: a download is large, and a phone starts none here.
import type { ModelSetup } from '../local-model/setup';
import { isAppPage, type PageEvent } from './app-page';
import type { IpcMainLike } from './handler-types';

export function registerLocalModel(ipcMain: Pick<IpcMainLike, 'handle'>, setup: Pick<ModelSetup, 'state' | 'download' | 'cancel' | 'tryIt'>): void {
  ipcMain.handle('get-local-model', (event: PageEvent | null) => (isAppPage(event) ? setup.state() : null));
  ipcMain.handle('download-local-model', async (event: PageEvent | null, name: unknown) => {
    if (isAppPage(event) && typeof name === 'string') await setup.download(name);
  });
  ipcMain.handle('cancel-local-model-download', (event: PageEvent | null) => {
    if (isAppPage(event)) setup.cancel();
  });
  ipcMain.handle('try-local-model', (event: PageEvent | null) => (isAppPage(event) ? setup.tryIt() : null));
}
