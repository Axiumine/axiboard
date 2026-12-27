// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The frame that shows what Axiboard does with the mouse and the keyboard: what
// it shows, and its buttons. Its page alone has them; the board of the
// voice and a paired phone pause and stop the plan itself.

import type { ControlAsk, ControlNow } from '../../common/ipc/screen-control-api';
import { isAppPage, type PageEvent } from './app-page';
import type { IpcMainLike } from './handler-types';

export interface FrameCalls {
  isFrame: (page: unknown) => boolean;
  now: () => ControlNow | null;
  ask: Readonly<Record<ControlAsk, () => unknown>>;
}

const ASKS: readonly string[] = ['pause', 'resume', 'stop', 'do-it'] satisfies ControlAsk[];
const isAsk = (value: unknown): value is ControlAsk => ASKS.includes(String(value));

export function registerScreenControl(ipcMain: Pick<IpcMainLike, 'handle'>, { isFrame, now, ask }: FrameCalls): void {
  const isIts = (event: PageEvent | null): boolean => isAppPage(event) && isFrame(event?.sender);
  ipcMain.handle('get-screen-control', (event: PageEvent | null) => (isIts(event) ? now() : null));
  ipcMain.handle('ask-screen-control', (event: PageEvent | null, what: unknown) => {
    if (isIts(event) && isAsk(what)) ask[what]();
  });
}
