// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions of sessions that wait for the user (manage/confirmations.ts),
// and the answer to one, from a window or a paired phone.
import type { Confirmations } from '../manage/confirmations';
import { isAppPage } from './app-page';
import type { PageEvent } from './app-page';
import type { IpcMainLike } from './handler-types';

export function registerConfirmations(ipcMain: Pick<IpcMainLike, 'handle'>, confirmations: Confirmations): void {
  ipcMain.handle('get-confirmations', () => confirmations.list());
  // Only true is a yes, from one of the app's pages or a paired phone, whose calls have no event (remote-api.ts).
  ipcMain.handle('answer-confirmation', (event: PageEvent | null, id: unknown, yes: unknown) => ({
    ok: (event === null || isAppPage(event)) && confirmations.answer(String(id), yes === true),
  }));
}
