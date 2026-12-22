// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue (merge-queue/), put together from what main.ts has. main.ts starts it with the app and stops it
// at the quit; a deleted project takes its queue with it. Its tools for sessions join Axiboard's own, and each
// session is told how what it sent ended.

import { setTimeout as sleep } from 'node:timers/promises';
import { messageOf } from '../../common/unknown-values';
import { FactoryStore } from '../factory/store';
import { runGit } from '../factory/git-run';
import type { DbModule } from '../main-types';
import { briefSection } from '../merge-queue/brief';
import type { QueueEngine } from '../merge-queue/engine';
import { createGitMqEngine } from '../merge-queue/git-mq-engine';
import { createRunner, endPrograms, locateGitMq } from '../merge-queue/git-mq-program';
import { Outcomes } from '../merge-queue/outcomes';
import { MergeQueueService } from '../merge-queue/service';
import { createQueueSessions, type QueueSessions } from '../merge-queue/session-bridge';
import type { SessionHost } from '../merge-queue/session-place';
import type * as Projects from '../projects';

export interface MergeQueueWiringDeps {
  db: Pick<DbModule, 'database' | 'getSetting' | 'setSetting' | 'deleteSetting' | 'listProjects' | 'listProjectFolders'>;
  projects: Pick<typeof Projects, 'onProjectDeleted' | 'addBriefSection' | 'syncProjectBrief'>;
  emit: (channel: string, ...args: unknown[]) => void;
  log: { warn: (...args: unknown[]) => void };
  /** The sessions' side of the app (session-control-wiring.ts). */
  sessions: { readonly queueHost: SessionHost; serveQueue: (sessions: QueueSessions) => void };
}

type Warn = (message: string) => void;

/** The managed block says how work lands: written again when what it says of the queue changes. */
function briefFollower({ db, projects }: Pick<MergeQueueWiringDeps, 'db' | 'projects'>, warn: Warn): (projectId: string) => void {
  const written = new Map<string, string>();
  projects.addBriefSection(id => briefSection(db, id));
  return (projectId) => {
    const section = briefSection(db, projectId);
    if (written.get(projectId) === section) return;
    written.set(projectId, section);
    projects.syncProjectBrief(projectId).catch((err: unknown) => warn(messageOf(err)));
  };
}

function createService({ db, emit, ...deps }: MergeQueueWiringDeps, engine: QueueEngine, followed: (repository: string) => void, warn: Warn): MergeQueueService {
  const factory = new FactoryStore(db.database);
  const brief = briefFollower({ db, projects: deps.projects }, warn);
  return new MergeQueueService({
    engine,
    git: runGit,
    run: createRunner(),
    program: () => locateGitMq(),
    store: db,
    projects: () => db.listProjects().map(({ id, root }) => ({ id, folders: [root, ...db.listProjectFolders(id).map(folder => folder.path)] })),
    checkCommand: (projectId, repository) => new Map(Object.entries(factory.settings(projectId).folders)).get(repository)?.checkCommand ?? '',
    emit: (projectId) => {
      emit('merge-queue-changed', projectId);
      brief(projectId);
    },
    warn,
    endPrograms,
    followed,
  });
}

export function createMergeQueue(deps: MergeQueueWiringDeps): MergeQueueService {
  const { db, projects, log, sessions } = deps;
  const warn: Warn = (message) => { log.warn('[merge-queue]', message); };
  const engine = createGitMqEngine();
  const host = sessions.queueHost;
  const shared = { engine, git: runGit, host, store: db, projects: () => db.listProjects() };
  const outcomes = new Outcomes({ ...shared, warn });
  const service = createService(deps, engine, (repository) => { void outcomes.look(repository); }, warn);
  service.onEvent((projectIds, repository, event) => outcomes.onEvent(projectIds, repository, event));
  sessions.serveQueue(createQueueSessions({
    ...shared,
    outcomes,
    view: projectId => service.view(projectId),
    update: folder => service.update(folder),
    pause: (ms, signal) => sleep(ms, undefined, signal ? { signal } : {}).catch(() => {}),
    now: () => Date.now(),
    log: warn,
  }));
  projects.onProjectDeleted(({ projectId }) => {
    service.projectDeleted(projectId).catch((err: unknown) => warn(messageOf(err)));
  });
  return service;
}
