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
import { workboard } from '../workboard/tools';

export interface WorkboardWiringDeps {
  db: Pick<DbModule, 'database' | 'getProject' | 'listProjects' | 'listProjectFolders' | 'DATA_DIR'>;
  wrappers: Pick<Wrappers, 'guarded'>;
  emit: (channel: string, ...args: unknown[]) => void;
}

export function createWorkboard(ipcMain: Pick<IpcMainLike, 'handle'>, { db, wrappers, emit }: WorkboardWiringDeps): WorkboardService {
  const store = new WorkboardStore(db.database, { newId: randomUUID, onChange: (change: WorkboardChanged) => emit('workboard-changed', change) });
  store.sweep();
  const service = new WorkboardService({ store, projects: db, listFiles: listFileNames });
  registerWorkboard(ipcMain, service, wrappers);
  // The sessions' tools (agent-tools-wiring.ts) are made before this, and find it here.
  workboard.service = service;
  beforeProjectDeleted(({ id }) => {
    const project = db.getProject(id);
    const kept = project ? exportBeforeDelete(store, project, { dataDir: db.DATA_DIR, now: new Date() }) : { dir: null };
    return 'error' in kept ? kept : { clean: () => forgetWorkboards(db.database, id) };
  });
  return service;
}
