// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Overview (overview/), put together from what main.ts has. A paired phone asks for the same
// (remote-overview.ts); what it holds of a deleted project goes with the rest (maintenance/project-data.ts).
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { DbModule } from '../main-types';
import { registerOverview } from '../overview/ipc';
import { OverviewLayouts } from '../overview/layouts';
import '../remote-overview';

export interface OverviewWiringDeps {
  db: Pick<DbModule, 'database' | 'getProject'>;
  wrappers: Pick<Wrappers, 'guarded'>;
  emit: (channel: string, ...args: unknown[]) => void;
  log: { warn: (...args: unknown[]) => void };
}

export interface Overview {
  layouts: OverviewLayouts;
}

export function createOverview(ipcMain: Pick<IpcMainLike, 'handle'>, { db, wrappers, emit, log }: OverviewWiringDeps): Overview {
  const layouts = new OverviewLayouts(db.database, { warn: (message) => { log.warn('[overview]', message); } });
  registerOverview(ipcMain, wrappers, {
    layouts,
    isProject: projectId => db.getProject(projectId) !== null,
    layoutChanged: (projectId) => { emit('overview-layout-changed', projectId); },
  });
  return { layouts };
}
