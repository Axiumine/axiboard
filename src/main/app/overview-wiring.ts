// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Overview (overview/), put together from what main.ts has: its layouts, and the hub that reads the sources
// of its widgets through the app's own handlers. A paired phone asks for the same (remote-overview.ts); what it holds of
// a deleted project goes with the rest (maintenance/project-data.ts).
import type { Sink } from '../broadcast';
import { present } from '../../common/unknown-values';
import { getHandler } from '../ipc-registry';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { DbModule } from '../main-types';
import { listPendingDiffs } from '../mcp-bridge';
import { createGitHubLimit, gitHubHostOf, gitHubResetOf } from '../overview/github-limit';
import { createSourceHub, type SourceHub } from '../overview/hub';
import { registerOverview } from '../overview/ipc';
import { OverviewLayouts } from '../overview/layouts';
import { createProjectSessions, type ProjectSessionsDeps } from '../overview/project-sessions';
import { pullsReader } from '../overview/readers/forge';
import { planReader } from '../overview/readers/plan';
import { waitingReader } from '../overview/readers/sessions';
import type { OverviewProject } from '../overview/reading';
import '../remote-overview';

export interface OverviewWiringDeps {
  db: Pick<DbModule, 'database' | 'listProjectFolders'> & ProjectSessionsDeps['db'];
  wrappers: Pick<Wrappers, 'guarded'>;
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: Sink) => unknown;
  activeSessions: ProjectSessionsDeps['live'];
  log: { warn: (...args: unknown[]) => void };
}

export interface Overview {
  layouts: OverviewLayouts;
  hub: SourceHub;
}

type Warn = (message: string) => void;

function createHub({ db, emit, activeSessions }: OverviewWiringDeps, warn: Warn): SourceHub {
  const sessions = createProjectSessions({ db, live: activeSessions });
  const now = Date.now;
  return createSourceHub({
    readers: { plan: planReader, waiting: waitingReader({ pendingDiffs: listPendingDiffs, titleOf: sessions.titleOf }), pulls: pullsReader },
    projectOf(projectId): OverviewProject | null {
      const project = db.getProject(projectId);
      return project && { id: project.id, name: project.name, root: project.root, folders: db.listProjectFolders(projectId).map(({ path }) => path) };
    },
    ask: (channel, ...args) => present(getHandler(channel), `handler of ${channel}`).fn(null, ...args),
    limit: createGitHubLimit({ now, hostOf: gitHubHostOf, resetOf: gitHubResetOf, warn }),
    emit, now, sessions, warn,
  });
}

export function createOverview(ipcMain: Pick<IpcMainLike, 'handle'>, deps: OverviewWiringDeps): Overview {
  const { db, wrappers, emit, addSink, log } = deps;
  const warn: Warn = (message) => { log.warn('[overview]', message); };
  const layouts = new OverviewLayouts(db.database, { warn });
  const hub = createHub(deps, warn);
  addSink((channel, args) => { hub.hear(channel, args); });
  registerOverview(ipcMain, wrappers, {
    layouts,
    hub,
    isProject: projectId => db.getProject(projectId) !== null,
    layoutChanged: (projectId) => { emit('overview-layout-changed', projectId); },
  });
  return { layouts, hub };
}
