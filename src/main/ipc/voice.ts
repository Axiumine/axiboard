// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice's panel: what the user types to it, the line they click in a list,
// and the last things said with what came of them. For the pages of the app
// alone: a paired phone has no such call.
import type { Immediate } from '../voice/immediate';
import { isAppPage } from './app-page';
import type { PageEvent } from './app-page';
import type { IpcMainLike } from './handler-types';

/** Longer than this nobody types to be done at once; it is for a session. */
const MAX_CHARS = 4000;

export function registerVoice(ipcMain: Pick<IpcMainLike, 'handle'>, immediate: Pick<Immediate, 'turns' | 'said' | 'pick'>): void {
  ipcMain.handle('get-voice-turns', (event: PageEvent | null) => (isAppPage(event) ? immediate.turns() : []));
  ipcMain.handle('say-to-voice', async (event: PageEvent | null, text: unknown, startedAt: unknown) => {
    const said = typeof text === 'string' ? text.trim().slice(0, MAX_CHARS) : '';
    // With no time it began before everything, and answers nothing that is open.
    if (isAppPage(event) && said) await immediate.said(said, typeof startedAt === 'number' ? startedAt : 0);
  });
  ipcMain.handle('pick-for-voice', async (event: PageEvent | null, turn: unknown, place: unknown) => {
    if (isAppPage(event)) await immediate.pick(Number(turn), Number(place));
  });
}
