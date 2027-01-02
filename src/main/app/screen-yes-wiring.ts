// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phones that may say yes to the screen, put together with the app: what a
// paired phone calls, what the settings show, and a device that is taken away,
// which loses its key too.

import type { Sink } from '../broadcast';
import type { IpcMainLike } from '../ipc/handler-types';
import { isAppPage, type PageEvent } from '../ipc/app-page';
import type { Confirmations } from '../manage/confirmations';
import { bindRemoteScreenYes } from '../remote-screen-yes';
import type { SignedYes } from '../screen/signed-yes';

interface ScreenYesWiringDeps {
  ipcMain: Pick<IpcMainLike, 'handle'>;
  addSink: (sink: Sink) => unknown;
  confirmations: () => Confirmations;
  signedYes: SignedYes;
}

const NOT_A_PAGE = { ok: false, why: 'Only the app itself does this.' };

export function serveScreenYes({ ipcMain, addSink, confirmations, signedYes }: ScreenYesWiringDeps): void {
  bindRemoteScreenYes({ confirmations, signedYes });
  ipcMain.handle('get-screen-phones', async () => ({ isHere: signedYes.isHere, phones: await signedYes.phones() }));
  ipcMain.handle('remove-screen-phone', (event: PageEvent | null, id: unknown) => (isAppPage(event) ? signedYes.remove(String(id)) : NOT_A_PAGE));
  addSink((channel, [id]) => {
    if (channel === 'remote-device-removed') void signedYes.deviceIsGone(String(id));
  });
}
