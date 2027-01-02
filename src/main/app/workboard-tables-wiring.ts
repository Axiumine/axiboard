// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of the Workboard (workboard/tables/), with what of Axiboard they show read from the app as it has it, and
// told to the views when the app says it changed.
import { randomUUID } from 'node:crypto';
import type { TablesChanged } from '../../../shared/src/workboard/data/answers';
import type { SourceId } from '../../../shared/src/workboard/data/sources';
import { FactoryStore } from '../factory/store';
import * as issues from '../issues';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { DbModule } from '../main-types';
import { createProjectSessions, liveSessionIn, type LiveSession } from '../overview/project-sessions';
import { workboard } from '../workboard/current';
import { registerTables } from '../workboard/tables/ipc';
import { TableService } from '../workboard/tables/service';
import { planSources, type PlanDeps } from '../workboard/tables/sources/plan';
import { pullSource, type PullDeps } from '../workboard/tables/sources/pulls';
import { jobSource, scheduleSource, sessionSource, type SessionSeen } from '../workboard/tables/sources/readonly';
import { TableStore } from '../workboard/tables/store';

/** What the tables read of projects.ts. */
export interface TableProjects {
  readProjectPlan: PlanDeps['read'];
  applyPlanOps: PlanDeps['apply'];
  projectGitFolders: PullDeps['folders'];
  projectPullRequests: PullDeps['pulls'];
}

export interface TablesWiringDeps {
  db: Pick<DbModule, 'database' | 'getProject' | 'listProjects' | 'listSchedulesByProject' | 'getMeta' | 'getAllMeta' | 'getAllCached' | 'getCachedSessionInfo'>;
  projects: TableProjects;
  live: ReadonlyMap<string, LiveSession>;
  wrappers: Pick<Wrappers, 'guarded'>;
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: (channel: string, args: unknown[]) => void) => unknown;
}

const stateOf = (session: LiveSession | undefined): SessionSeen['state'] => {
  if (!session || session.exited) return 'closed';
  return session._cliBusy || session._subagentsBusy ? 'working' : 'open';
};

function sessionsOf({ db, live }: TablesWiringDeps): (projectId: string) => SessionSeen[] {
  const sessions = createProjectSessions({ db, live });
  return (projectId) =>
    [...sessions.idsOf(projectId)].map((id) => {
      const row = db.getCachedSessionInfo(id);
      return { id, title: sessions.titleOf(id) || 'New session', state: stateOf(liveSessionIn(live, id)), cli: row?.runtime ?? '', modified: row?.modified ?? null };
    });
}

function sourcesOf(deps: TablesWiringDeps) {
  const { db, projects } = deps;
  const factory = new FactoryStore(db.database);
  return [
    ...planSources({ read: (id) => projects.readProjectPlan(id), apply: (id, ops) => projects.applyPlanOps(id, ops) }),
    scheduleSource((id) => db.listSchedulesByProject(id)),
    sessionSource(sessionsOf(deps)),
    pullSource({ folders: (id) => projects.projectGitFolders(id), pulls: (id, folder) => projects.projectPullRequests(id, folder), issues: (folder) => issues.list(folder) }),
    jobSource((id) => factory.listJobs(id)),
  ];
}

/** Which tables of sources an event of the app is about; none for the others. */
const ABOUT: Readonly<Record<string, readonly SourceId[]>> = {
  'project-plan-changed': ['axiboard:plan', 'axiboard:todos'],
  'factory-changed': ['axiboard:jobs'],
  // Sent often: a view reads again only what it shows.
  'projects-changed': ['axiboard:sessions', 'axiboard:schedules'],
};

const RENAMED = new Set(['session-detected', 'session-forked']);

/** What an event of the app changes for the tables. */
function heard(store: TableStore, tell: (change: TablesChanged) => void, channel: string, [from, to]: unknown[]): void {
  const about = Object.hasOwn(ABOUT, channel) ? ABOUT[channel] : undefined;
  const projectId = channel !== 'projects-changed' && typeof from === 'string' ? from : null;
  for (const tableId of about ?? []) tell({ projectId, tableId });
  // A session that changes its id stays the one that changed what it changed.
  if (RENAMED.has(channel) && typeof from === 'string' && typeof to === 'string' && to) store.rekey(from, to);
}

export function createWorkboardTables(ipcMain: Pick<IpcMainLike, 'handle'>, deps: TablesWiringDeps): { service: TableService; store: TableStore } {
  const { db, wrappers, emit, addSink } = deps;
  const tell = (change: TablesChanged): void => emit('workboard-tables-changed', change);
  const store = new TableStore(db.database, { newId: randomUUID, onChange: tell });
  store.sweep();
  const service = new TableService({ store, sources: sourcesOf(deps), hasProject: (id) => !!db.getProject(id) });
  addSink((channel, args) => heard(store, tell, channel, args));
  registerTables(ipcMain, service, wrappers);
  workboard.tables = service;
  return { service, store };
}
