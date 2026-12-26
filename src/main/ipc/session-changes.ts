// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What sessions changed with their tools, and the user's undo of it
// (manage/change-view.ts). For the computer's windows only.
import type { createChangeView } from '../manage/change-view';
import type { IpcMainLike } from './handler-types';

export function registerSessionChanges(ipcMain: Pick<IpcMainLike, 'handle'>, view: ReturnType<typeof createChangeView>): void {
  ipcMain.handle('get-changed-sessions', () => view.sessions());
  ipcMain.handle('get-session-changes', (_event: unknown, sessionId: unknown) => view.list(String(sessionId)));
  ipcMain.handle('undo-session-change', (_event: unknown, sessionId: unknown, changeId: unknown) => view.undo(String(sessionId), Number(changeId)));
}
