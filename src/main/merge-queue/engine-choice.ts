// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which engine runs a queue. git-mq is not tried on Windows, which gets the app's own; AXIBOARD_MERGE_QUEUE_ENGINE=native
// gives it to every system. The choice is saved when a queue is turned on, and every operation on the repository goes
// to that engine: two engines would not see each other's entries.

import type { QueueEngine } from './engine';
import { repositoryOf } from './repositories';
import { readSettings } from './settings';
import type { EngineKind, SettingsStore } from './settings';
import type { RunGit } from './worktree-git';

export function defaultEngine(platform: string = process.platform, env: NodeJS.ProcessEnv = process.env): EngineKind {
  return platform === 'win32' || env.AXIBOARD_MERGE_QUEUE_ENGINE === 'native' ? 'native' : 'git-mq';
}

export interface RoutedDeps {
  engines: Record<EngineKind, QueueEngine>;
  git: RunGit;
  store: SettingsStore;
  projects: () => { id: string }[];
  platform?: string;
  env?: NodeJS.ProcessEnv;
}

/** The engine of the repository a folder is in: the one its queue was turned on with. */
async function engineAt({ engines, git, store, projects, platform, env }: RoutedDeps, folder: string): Promise<QueueEngine> {
  const root = (await repositoryOf(git, folder))?.root ?? '';
  const on = projects()
    .map(({ id }) => readSettings(store, id))
    .find((settings) => settings.enabled && settings.repository === root);
  return engines[on ? (on.engine ?? 'git-mq') : defaultEngine(platform, env)];
}

export function createRoutedEngine(deps: RoutedDeps): QueueEngine {
  const at = <T>(folder: string, operation: (engine: QueueEngine) => Promise<T>): Promise<T> => engineAt(deps, folder).then(operation);
  return {
    watched: Object.values(deps.engines).flatMap((engine) => engine.watched ?? []),
    status: (folder) => at(folder, (engine) => engine.status(folder)),
    submit: (folder, request) => at(folder, (engine) => engine.submit(folder, request)),
    claim: (folder, request) => at(folder, (engine) => engine.claim(folder, request)),
    cancel: (folder, id) => at(folder, (engine) => engine.cancel(folder, id)),
    retry: (folder, id) => at(folder, (engine) => engine.retry(folder, id)),
    sync: (folder) => at(folder, (engine) => engine.sync(folder)),
    pause: (folder) => at(folder, (engine) => engine.pause(folder)),
    resume: (folder) => at(folder, (engine) => engine.resume(folder)),
    drain: (folder, request) => at(folder, (engine) => engine.drain(folder, request)),
    failures: (folder, query) => at(folder, (engine) => engine.failures(folder, query)),
    events: (folder) => at(folder, (engine) => engine.events(folder)),
  };
}
