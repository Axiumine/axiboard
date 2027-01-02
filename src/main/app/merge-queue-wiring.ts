// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue (merge-queue/), put together from what main.ts has. main.ts starts it with the app and stops it
// at the quit; a deleted project takes its queue with it. Its tools for sessions join Axiboard's own, each session
// is told how what it sent ended, and the Queue tab asks of it what it shows; so does a paired phone (remote-merge-queue.ts).

import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { messageOf } from '../../common/unknown-values';
import { FactoryStore } from '../factory/store';
import { runGit } from '../factory/git-run';
import type { DbModule } from '../main-types';
import type { IpcMainLike } from '../ipc/handler-types';
import { briefSection } from '../merge-queue/brief';
import { createDashboards } from '../merge-queue/dashboard';
import type { QueueEngine } from '../merge-queue/engine';
import { createRoutedEngine } from '../merge-queue/engine-choice';
import { Fixers, type FixerHost } from '../merge-queue/fixers';
import { createGitMqEngine } from '../merge-queue/git-mq-engine';
import { registerMergeQueue } from '../merge-queue/ipc';
import { lower } from '../low-priority';
import { createRunner, endPrograms, locateGitMq } from '../merge-queue/git-mq-program';
import type { RunProgram } from '../merge-queue/git-mq-program';
import { defaultPrograms, endChecks } from '../merge-queue/native/check-run';
import { createNativeEngine } from '../merge-queue/native/native-engine';
import { Outcomes } from '../merge-queue/outcomes';
import { MergeQueueService } from '../merge-queue/service';
import { createQueueSessions, type QueueSessions } from '../merge-queue/session-bridge';
import type { SessionHost } from '../merge-queue/session-place';
import type * as Projects from '../projects';
import { quotaCheck, type QuotaAccounts, type QuotaReaders } from './merge-queue-quota';
import '../remote-merge-queue';

export interface MergeQueueWiringDeps {
  ipcMain: Pick<IpcMainLike, 'handle' | 'on'>;
  db: Pick<DbModule, 'database' | 'getSetting' | 'setSetting' | 'deleteSetting' | 'listProjects' | 'listProjectFolders'>;
  projects: Pick<typeof Projects, 'onProjectDeleted' | 'addBriefSection' | 'syncProjectBrief' | 'claudeAccountOf'>;
  claudeAccounts: QuotaAccounts;
  /** The usage of the CLIs; the app's own when left out. */
  usage?: QuotaReaders;
  emit: (channel: string, ...args: unknown[]) => void;
  log: { warn: (...args: unknown[]) => void };
  /** The sessions' side of the app (session-control-wiring.ts). */
  sessions: { readonly queueHost: SessionHost; readonly fixerHost: FixerHost; serveQueue: (sessions: QueueSessions) => void };
}

type Warn = (message: string) => void;

/** The managed block says how work lands: written again when what it says of the queue changes. */
function briefFollower({ db, projects }: Pick<MergeQueueWiringDeps, 'db' | 'projects'>, warn: Warn): (projectId: string) => void {
  const written = new Map<string, string>();
  projects.addBriefSection((id) => briefSection(db, id));
  return (projectId) => {
    const section = briefSection(db, projectId);
    if (written.get(projectId) === section) return;
    written.set(projectId, section);
    projects.syncProjectBrief(projectId).catch((err: unknown) => warn(messageOf(err)));
  };
}

type CheckCommand = (projectId: string, repository: string) => string;

/** What the service tells the rest of the app: a repository it follows from now on, each look, and the quit. */
interface ServiceHooks {
  followed: (repository: string) => void;
  looked: () => void;
  quit: () => void;
  checkCommand: CheckCommand;
  turnedOff: (projectId: string, entryIds: string[]) => void;
}

/** The check set for a repository in the software factory's settings. */
function checkCommands({ db }: Pick<MergeQueueWiringDeps, 'db'>): CheckCommand {
  const factory = new FactoryStore(db.database);
  return (projectId, repository) => new Map(Object.entries(factory.settings(projectId).folders)).get(repository)?.checkCommand ?? '';
}

/** git-mq; its checks, as those of the app's own engine, give way to the other programs of the computer. */
const createProgram = (): RunProgram => createRunner({ started: lower });

/** git-mq or the app's own, by the queue of each repository. */
function createEngine({ db }: Pick<MergeQueueWiringDeps, 'db'>): QueueEngine {
  const engines = { 'git-mq': createGitMqEngine({ run: createProgram() }), native: createNativeEngine({ programs: { ...defaultPrograms(), started: lower } }) };
  return createRoutedEngine({ engines, git: runGit, store: db, projects: () => db.listProjects().map(({ id }) => ({ id })) });
}

function createService({ db, emit, ...deps }: MergeQueueWiringDeps, engine: QueueEngine, { followed, looked, quit, checkCommand, turnedOff }: ServiceHooks, warn: Warn): MergeQueueService {
  const brief = briefFollower({ db, projects: deps.projects }, warn);
  return new MergeQueueService({
    engine,
    git: runGit,
    run: createProgram(),
    program: () => locateGitMq(),
    store: db,
    projects: () => db.listProjects().map(({ id, name, root }) => ({ id, name, folders: [root, ...db.listProjectFolders(id).map((folder) => folder.path)] })),
    checkCommand,
    emit: (projectId) => {
      emit('merge-queue-changed', projectId);
      brief(projectId);
    },
    warn,
    endPrograms: quit,
    followed,
    looked,
    turnedOff,
  });
}

/** The fixers of rejected commits, over the service that reads the queues. */
function createFixers(deps: MergeQueueWiringDeps, engine: QueueEngine, service: () => MergeQueueService, warn: Warn): Fixers {
  const { db, sessions, emit } = deps;
  return new Fixers({
    engine,
    warn,
    git: runGit,
    store: db,
    host: sessions.queueHost,
    sessions: sessions.fixerHost,
    projects: () => db.listProjects(),
    view: (projectId) => service().view(projectId),
    quotaFull: quotaCheck(deps),
    emit: (projectId) => {
      emit('merge-queue-changed', projectId);
    },
    now: () => Date.now(),
    newId: () => randomUUID(),
  });
}

/** What the service tells, handed to who acts on it; at the quit, what runs for it ends. */
function serviceHooks({ checkCommand, fixers, outcomes, dashboards }: { checkCommand: CheckCommand; fixers: Fixers; outcomes: Outcomes; dashboards: ReturnType<typeof createDashboards> }): ServiceHooks {
  return {
    checkCommand,
    looked: () => {
      void fixers.look();
    },
    followed: (repository) => {
      void outcomes.look(repository);
    },
    turnedOff: (projectId, entryIds) => {
      void outcomes.turnedOff(projectId, entryIds);
    },
    quit: () => {
      dashboards.closeAll();
      endPrograms();
      endChecks();
    },
  };
}

export function createMergeQueue(deps: MergeQueueWiringDeps): MergeQueueService {
  const { db, projects, log, sessions } = deps;
  const warn: Warn = (message) => {
    log.warn('[merge-queue]', message);
  };
  const engine = createEngine(deps);
  const host = sessions.queueHost;
  const shared = { engine, git: runGit, host, store: db, projects: () => db.listProjects() };
  const outcomes = new Outcomes({ ...shared, warn });
  const program = (): string | null => locateGitMq();
  const dashboards = createDashboards({ program, emit: deps.emit });
  const checkCommand = checkCommands(deps);
  const fixers: Fixers = createFixers(deps, engine, () => service, warn);
  const service: MergeQueueService = createService(deps, engine, serviceHooks({ checkCommand, fixers, outcomes, dashboards }), warn);
  registerMergeQueue(deps.ipcMain, { service, engine, host, dashboards, fixers, program, checkCommand, git: runGit, projectIds: () => db.listProjects().map((project) => project.id) });
  service.onEvent((projectIds, repository, event) => outcomes.onEvent(projectIds, repository, event));
  sessions.serveQueue(
    createQueueSessions({
      ...shared,
      outcomes,
      fixes: fixers,
      view: (projectId) => service.view(projectId),
      update: (folder) => service.update(folder),
      pause: (ms, signal) => sleep(ms, undefined, signal ? { signal } : {}).catch(() => {}),
      now: () => Date.now(),
      log: warn,
    }),
  );
  projects.onProjectDeleted(({ projectId }) => {
    service.projectDeleted(projectId).catch((err: unknown) => warn(messageOf(err)));
  });
  return service;
}
