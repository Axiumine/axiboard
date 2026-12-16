// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification centre as the windows ask for it, and the phones through the
// same handlers (remote-notifications.ts): a page of a box, the moves between
// the boxes, the deletes, and one clicked, whose session opens (not for a
// phone, which opens it on its own screen).

import { isBox } from '../../../shared/src/notifications-model';
import type { PageStart } from '../notification-store';
import type { UserNotifications } from '../user-notifications';
import type { IpcMainLike } from './handler-types';

const WRONG = { error: 'Wrong notification.' };

const idsOf = (value: unknown): number[] => (Array.isArray(value) ? value.filter((id): id is number => Number.isSafeInteger(id)) : []);

function startOf(value: unknown): PageStart | null {
  const { lastAt, id } = (value ?? {}) as PageStart;
  return Number.isSafeInteger(lastAt) && Number.isSafeInteger(id) ? { lastAt, id } : null;
}

export function register(ipcMain: IpcMainLike, get: () => UserNotifications): void {
  ipcMain.handle('get-notifications', (_event: unknown, box: unknown, before: unknown) => (isBox(box) ? get().page(box, startOf(before)) : WRONG));
  ipcMain.handle('move-notifications', (_event: unknown, ids: unknown, to: unknown) => (isBox(to) ? get().move(idsOf(ids), to) : WRONG));
  ipcMain.handle('move-all-notifications', (_event: unknown, from: unknown, to: unknown, upTo: unknown) => (
    isBox(from) && isBox(to) ? get().moveAll(from, to, Number(upTo)) : WRONG));
  ipcMain.handle('delete-notifications', (_event: unknown, ids: unknown) => get().remove(idsOf(ids)));
  ipcMain.handle('delete-all-notifications', (_event: unknown, box: unknown, upTo: unknown) => (isBox(box) ? get().removeAll(box, Number(upTo)) : WRONG));
  ipcMain.handle('open-notification', (_event: unknown, id: unknown) => get().open(Number(id)));
}
