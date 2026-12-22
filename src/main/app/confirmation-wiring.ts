// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions to the user, put together with what the app has: the windows
// and phones that hear of them and answer, and what makes one a no.

import type { Sink } from '../broadcast';
import { registerConfirmations } from '../ipc/confirmations';
import type { IpcMainLike } from '../ipc/handler-types';
import { Confirmations } from '../manage/confirmations';

export interface ConfirmationWiringDeps {
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: Sink) => unknown;
  ipcMain: Pick<IpcMainLike, 'handle'>;
  app: { on?: (event: 'will-quit', listener: () => void) => unknown };
}

export function createConfirmations({ emit, addSink, ipcMain, app }: ConfirmationWiringDeps): Confirmations {
  const confirmations = new Confirmations({ changed: open => { emit('confirmations-changed', open); } });
  registerConfirmations(ipcMain, confirmations);
  addSink((channel, [id, newId]) => {
    if (channel === 'process-exited') confirmations.sessionClosed(String(id));
    if (channel === 'session-detected' || channel === 'session-forked') confirmations.rekey(String(id), String(newId));
  });
  app.on?.('will-quit', () => { confirmations.closeAll(); });
  return confirmations;
}
