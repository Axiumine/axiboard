// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions that wait for the user (manage/confirmations.ts), and the
// answer to one, from a window or a paired phone. A call that no page of the
// app made is taken for a phone's (remote-api.ts), and so is the Overview's,
// which phones read too: neither hears of a question for the computer alone.
import type { Confirmations } from '../manage/confirmations';
import type { WebContents } from 'electron';
import { isAppPage } from './app-page';
import type { PageEvent } from './app-page';
import type { IpcMainLike } from './handler-types';

/** A call, and which page made it. */
type CallOfPage = PageEvent & { sender: WebContents };

export function registerConfirmations(ipcMain: Pick<IpcMainLike, 'handle'>, confirmations: Confirmations, isPageOnScreen: (page: WebContents) => boolean): void {
  ipcMain.handle('get-confirmations', (event: PageEvent | null) => (isAppPage(event) ? confirmations.list() : confirmations.forPhones()));
  // Only true is a yes, from one of the app's pages or a paired phone, whose calls have no event.
  ipcMain.handle('answer-confirmation', (event: PageEvent | null, id: unknown, yes: unknown) => {
    if (event === null) return { ok: confirmations.answerFromPhone(String(id), yes === true) };
    return { ok: isAppPage(event) && confirmations.answer(String(id), yes === true) };
  });
  ipcMain.handle('confirmation-in-sight', (event: CallOfPage | null, id: unknown, isInSight: unknown) => {
    if (event && isAppPage(event)) confirmations.inSight(String(id), event.sender.id, isInSight === true && isPageOnScreen(event.sender));
  });
}
