// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue (merge-queue/), put together from what main.ts has. main.ts starts it with the app and stops it
// at the quit; a deleted project takes its queue with it.

import { messageOf } from '../../common/unknown-values';
import { FactoryStore } from '../factory/store';
import { runGit } from '../factory/git-run';
import type { DbModule } from '../main-types';
import { createRoutedEngine } from '../merge-queue/engine-choice';
import { createGitMqEngine } from '../merge-queue/git-mq-engine';
import { createRunner, endPrograms, locateGitMq } from '../merge-queue/git-mq-program';
import { endChecks } from '../merge-queue/native/check-run';
import { createNativeEngine } from '../merge-queue/native/native-engine';
import { MergeQueueService } from '../merge-queue/service';
import type * as Projects from '../projects';

export interface MergeQueueWiringDeps {
  db: Pick<DbModule, 'database' | 'getSetting' | 'setSetting' | 'deleteSetting' | 'listProjects' | 'listProjectFolders'>;
  projects: Pick<typeof Projects, 'onProjectDeleted'>;
  emit: (channel: string, ...args: unknown[]) => void;
  log: { warn: (...args: unknown[]) => void };
}

export function createMergeQueue({ db, projects, emit, log }: MergeQueueWiringDeps): MergeQueueService {
  const factory = new FactoryStore(db.database);
  const warn = (message: string): void => { log.warn('[merge-queue]', message); };
  const ids = () => db.listProjects().map(({ id }) => ({ id }));
  const engines = { 'git-mq': createGitMqEngine(), native: createNativeEngine() };
  const service = new MergeQueueService({
    engine: createRoutedEngine({ engines, git: runGit, store: db, projects: ids }),
    git: runGit,
    run: createRunner(),
    program: () => locateGitMq(),
    store: db,
    projects: () => db.listProjects().map(({ id, root }) => ({ id, folders: [root, ...db.listProjectFolders(id).map(folder => folder.path)] })),
    checkCommand: (projectId, repository) => new Map(Object.entries(factory.settings(projectId).folders)).get(repository)?.checkCommand ?? '',
    emit: (projectId) => { emit('merge-queue-changed', projectId); },
    warn,
    endPrograms: () => { endPrograms(); endChecks(); },
  });
  projects.onProjectDeleted(({ projectId }) => {
    service.projectDeleted(projectId).catch((err: unknown) => warn(messageOf(err)));
  });
  return service;
}
