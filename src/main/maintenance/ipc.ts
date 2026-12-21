// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the settings ask about the database: the room it takes, and compacting it.
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { DatabaseMaintenance } from './service';

export function registerMaintenance(ipcMain: IpcMainLike, { guarded }: Pick<Wrappers, 'guarded'>, maintenance: DatabaseMaintenance): void {
  ipcMain.handle('get-database-space', guarded(() => maintenance.state()));
  ipcMain.handle('compact-database', guarded(() => maintenance.compactNow()));
}
