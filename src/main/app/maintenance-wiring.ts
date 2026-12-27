// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The care of the database (maintenance/), put together from what main.ts has:
// what the settings ask for, the weekly work on the search index, the
// compaction when the app quits, what goes with a project that is deleted, and
// the past of a project that the user deletes. A paired phone asks for the same
// (remote-maintenance.ts).
import path from 'node:path';
import type { PowerMonitor } from 'electron';
import { hasGone } from '../activity/forget';
import type { ActivityService } from '../activity/service';
import { createJobFiles } from '../factory/job-files';
import { FactoryStore } from '../factory/store';
import { createHandoffFiles } from '../handoff/files';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { DbModule } from '../main-types';
import { registerMaintenance } from '../maintenance/ipc';
import { OldProjectData } from '../maintenance/old-data';
import { ProjectData } from '../maintenance/project-data';
import { DatabaseMaintenance, type MaintenanceDeps } from '../maintenance/service';
import { beforeProjectDeleted } from '../project-hooks';
import type * as Projects from '../projects';
import '../remote-maintenance';

export interface MaintenanceWiringDeps extends Pick<MaintenanceDeps, 'indexer' | 'log'> {
  powerMonitor: Pick<PowerMonitor, 'on'>;
  db: Pick<DbModule, 'database' | 'getSetting' | 'setSetting' | 'DATA_DIR' | 'listProjects' | 'getAllMeta' | 'getAllCached' | 'getProject'>;
  projects: Pick<typeof Projects, 'onProjectDeleted'>;
  activity: Pick<ActivityService, 'queries'>;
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

const CHANGED = { activity: 'activity-changed', factory: 'factory-changed', plan: 'project-plan-changed' } as const;

/** What the database has of a project: it goes with the project, or its past alone when the user asks. */
function projectData({ db, projects, activity, indexer, emit }: MaintenanceWiringDeps): { oldData: OldProjectData; goOnDeleting: () => void } {
  const { database } = db;
  const factory = new FactoryStore(database);
  const files = createJobFiles(path.join(db.DATA_DIR, 'factory', 'jobs'));
  const data = new ProjectData({ database, db, queries: activity.queries, factory, files, handoffs: createHandoffFiles(db.DATA_DIR) });
  const forget = (): void => {
    void indexer.maintain({ kind: 'forget-gone' });
  };
  beforeProjectDeleted((project) => data.beforeDelete(project));
  projects.onProjectDeleted(({ projectId }) => {
    forget();
    data.afterDelete(projectId);
  });
  return {
    oldData: new OldProjectData({
      database,
      data,
      factory,
      files,
      indexer,
      now: () => new Date(),
      changed: (part, projectId) => {
        emit(CHANGED[part], projectId);
      },
    }),
    // A deletion that the app did not finish before it quit.
    goOnDeleting: () => {
      if (hasGone(database)) forget();
    },
  };
}

export function createMaintenance(ipcMain: IpcMainLike, deps: MaintenanceWiringDeps): Maintenance {
  const { powerMonitor, db, wrappers, emit, isUpdating, indexer, log } = deps;
  let isShuttingDown = false;
  const changed = (): void => {
    emit('database-changed');
  };
  const { oldData, goOnDeleting } = projectData(deps);
  const maintenance = new DatabaseMaintenance({
    database: db.database,
    getSetting: db.getSetting,
    setSetting: db.setSetting,
    indexer,
    log,
    changed,
    isHurried: () => isShuttingDown || isUpdating(),
  });
  registerMaintenance(ipcMain, wrappers, { maintenance, oldData, changed, isProject: (projectId) => db.getProject(projectId) !== null });
  const look = (): void => {
    void maintenance.mergeWhenDue();
  };
  return {
    start() {
      goOnDeleting();
      powerMonitor.on('shutdown', () => {
        isShuttingDown = true;
      });
      setTimeout(look, FIRST_LOOK_MS).unref();
      setInterval(look, LOOK_MS).unref();
    },
    beforeClosing: () => {
      maintenance.beforeClosing();
    },
  };
}
