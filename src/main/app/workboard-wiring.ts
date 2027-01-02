// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Workboard of the projects (workboard/), put together from what main.ts has. Its boards are kept as files before a
// project is deleted, and go with its rows; what was taken away from them goes for good after a while.
import { randomUUID } from 'node:crypto';
import type { WorkboardChanged } from '../../../shared/src/workboard/answers';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { DbModule } from '../main-types';
import { beforeProjectDeleted } from '../project-hooks';
import { listFileNames } from '../quick-open';
import { exportBeforeDelete } from '../workboard/export';
import { registerWorkboard } from '../workboard/ipc';
import { forgetWorkboards } from '../workboard/schema';
import { WorkboardService } from '../workboard/service';
import { WorkboardStore } from '../workboard/store';
import { workboard } from '../workboard/current';
import { exportTablesBeforeDelete } from '../workboard/tables/export';
import { forgetTables } from '../workboard/tables/schema';
import { createWorkboardTables, type TablesWiringDeps } from './workboard-tables-wiring';

export interface WorkboardWiringDeps extends Pick<TablesWiringDeps, 'projects' | 'live'> {
  db: Pick<DbModule, 'database' | 'getProject' | 'listProjects' | 'listProjectFolders' | 'DATA_DIR'> & TablesWiringDeps['db'];
  wrappers: Pick<Wrappers, 'guarded'>;
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: (channel: string, args: unknown[]) => void) => unknown;
}

export function createWorkboard(ipcMain: Pick<IpcMainLike, 'handle'>, { db, wrappers, emit, addSink, projects, live }: WorkboardWiringDeps): WorkboardService {
  const store = new WorkboardStore(db.database, { newId: randomUUID, onChange: (change: WorkboardChanged) => emit('workboard-changed', change) });
  store.sweep();
  // A session that changes its id stays the one that made what it made, a branch of a conversation too.
  addSink((channel, [from, to]) => {
    if ((channel === 'session-detected' || channel === 'session-forked') && typeof from === 'string' && typeof to === 'string' && to) store.rekey(from, to);
  });
  const service = new WorkboardService({ store, projects: db, listFiles: listFileNames });
  registerWorkboard(ipcMain, service, wrappers);
  const tables = createWorkboardTables(ipcMain, { db, projects, live, wrappers, emit, addSink });
  // The sessions' tools (agent-tools-wiring.ts) are made before this, and find it here.
  workboard.service = service;
  beforeProjectDeleted(({ id }) => {
    const project = db.getProject(id);
    const when = { dataDir: db.DATA_DIR, now: new Date() };
    const boards = project ? exportBeforeDelete(store, project, when) : { dir: null };
    const kept = 'error' in boards || !project ? boards : exportTablesBeforeDelete(tables.store, project, when);
    const forget = (): void => {
      forgetWorkboards(db.database, id);
      forgetTables(db.database, id);
    };
    return 'error' in kept ? kept : { clean: forget };
  });
  return service;
}
