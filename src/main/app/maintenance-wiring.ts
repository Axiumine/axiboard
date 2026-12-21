// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The care of the database (maintenance/), put together from what main.ts has:
// what the settings ask for, the weekly work on the search index, and the
// compaction when the app quits.
import type { PowerMonitor } from 'electron';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { DbModule } from '../main-types';
import { registerMaintenance } from '../maintenance/ipc';
import { DatabaseMaintenance, type MaintenanceDeps } from '../maintenance/service';

export interface MaintenanceWiringDeps extends Pick<MaintenanceDeps, 'indexer' | 'log'> {
  powerMonitor: Pick<PowerMonitor, 'on'>;
  db: Pick<DbModule, 'database' | 'getSetting' | 'setSetting'>;
  wrappers: Pick<Wrappers, 'guarded'>;
  emit: (channel: string, ...args: unknown[]) => void;
  /** An update is being installed: the app quits for it. */
  isUpdating: () => boolean;
}

export interface Maintenance {
  /** Once the app is ready: Electron's powerMonitor is there from then on. */
  start(): void;
  /** The last thing before the database is closed. */
  beforeClosing(): void;
}

/** The first look, once the start is over, and the next ones. */
const FIRST_LOOK_MS = 10 * 60 * 1000;
const LOOK_MS = 6 * 60 * 60 * 1000;

export function createMaintenance(ipcMain: IpcMainLike, deps: MaintenanceWiringDeps): Maintenance {
  const { powerMonitor, db, wrappers, emit, isUpdating, indexer, log } = deps;
  let isShuttingDown = false;
  const maintenance = new DatabaseMaintenance({
    database: db.database, getSetting: db.getSetting, setSetting: db.setSetting, indexer, log,
    changed: () => { emit('database-changed'); }, isHurried: () => isShuttingDown || isUpdating(),
  });
  registerMaintenance(ipcMain, wrappers, maintenance);
  const look = (): void => { void maintenance.mergeWhenDue(); };
  return {
    start() {
      powerMonitor.on('shutdown', () => { isShuttingDown = true; });
      setTimeout(look, FIRST_LOOK_MS).unref();
      setInterval(look, LOOK_MS).unref();
    },
    beforeClosing: () => { maintenance.beforeClosing(); },
  };
}
