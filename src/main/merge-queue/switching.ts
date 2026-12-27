// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Turning a project's merge queue on and off. Projects that share a repository share its set-up: it is taken back when
// the last of them turns its queue off.

import { messageOf } from '../../common/unknown-values';
import { queueUnsupportedReason } from './engine';
import { defaultEngine } from './engine-choice';
import type { GuardDeps } from './guards';
import { repositoriesOf, repositoryOf } from './repositories';
import type { Repository } from './repositories';
import { forgetCursor, readSettings, saveSettings } from './settings';
import type { EngineKind, Landing, QueueSettings, SettingsStore, Strategy, Written } from './settings';
import { setUp, tearDown } from './setup';

export interface ProjectFolders {
  id: string;
  name?: string;
  folders: string[];
}

export interface SwitchingDeps extends GuardDeps {
  store: SettingsStore;
  projects: () => ProjectFolders[];
  /** The check command set for a repository of the project (the software factory's setting), '' when none. */
  checkCommand: (projectId: string, repository: string) => string;
  platform?: string;
  env?: NodeJS.ProcessEnv;
}

export interface ActivationRequest {
  repository?: string;
  landing?: Landing;
  strategy?: Strategy;
}

export type Activation =
  | { ok: true; repository: string; warnings: string[] }
  /** `repositories` when one of them has to be chosen. */
  | { ok: false; error: string; repositories?: string[] };

const refused = (error: string, repositories?: string[]): Activation => ({ ok: false, error, ...(repositories ? { repositories } : {}) });

/** The repositories of the project the queue can be turned on for. */
export async function choices(deps: SwitchingDeps, projectId: string): Promise<string[]> {
  const project = deps.projects().find((one) => one.id === projectId);
  return (await repositoriesOf(deps.git, project?.folders ?? [])).map((repository) => repository.root);
}

/** The other projects that have the queue on for the same repository. */
function sharers(deps: Pick<SwitchingDeps, 'store' | 'projects'>, projectId: string, repository: string): string[] {
  return deps
    .projects()
    .map((project) => project.id)
    .filter((id) => {
      const settings = readSettings(deps.store, id);
      return id !== projectId && settings.enabled && settings.repository === repository;
    });
}

/** Another project with the queue on for the same repository takes over what was written; true when there is one. */
function handOver(deps: SwitchingDeps, projectId: string, repository: string, written: Written): boolean {
  const other = sharers(deps, projectId, repository).at(0);
  if (other === undefined) return false;
  const settings = readSettings(deps.store, other);
  const own = settings.written;
  saveSettings(deps.store, other, {
    ...settings,
    written: {
      config: own?.config ?? written.config,
      exclude: (own?.exclude ?? false) || written.exclude,
      hooks: { ...written.hooks, ...own?.hooks },
    },
  });
  return true;
}

/** The queue is the repository's: the projects that share it have one choice, and know the file written last. */
function share(deps: SwitchingDeps, others: string[], choice: Pick<QueueSettings, 'landing' | 'strategy' | 'target' | 'engine'>, { config, exclude }: Written): void {
  for (const id of others) {
    const settings = readSettings(deps.store, id);
    const own = settings.written;
    const written = config === null ? own : { config, exclude: own?.exclude === true || exclude, hooks: { ...own?.hooks } };
    saveSettings(deps.store, id, { ...settings, ...choice, written });
  }
}

/** A project that has the queue on for a repository, by the name the user knows, and how its commits land. */
export interface Sharer {
  name: string;
  landing: Landing;
  /** The .mq.toml Axiboard wrote for it, when the file is its to take back. */
  config: string | null;
}

export function sharing(deps: Pick<SwitchingDeps, 'store' | 'projects'>, projectId: string, repository: string): Sharer[] {
  const names = new Map(deps.projects().map((project) => [project.id, project.name ?? project.id]));
  return sharers(deps, projectId, repository).map((id) => {
    const { landing, written } = readSettings(deps.store, id);
    return { name: names.get(id) ?? id, landing, config: written?.config ?? null };
  });
}

export async function deactivate(deps: SwitchingDeps, projectId: string): Promise<void> {
  const settings = readSettings(deps.store, projectId);
  const { repository, written } = settings;
  if (written && repository && !handOver(deps, projectId, repository, written)) {
    const found = await repositoryOf(deps.git, repository);
    if (found) await tearDown(deps.git, found, written);
  }
  saveSettings(deps.store, projectId, { ...settings, enabled: false, written: null });
  forgetCursor(deps.store, projectId);
}

/** The repository asked for, or the only one; else why there is none. */
function pick(repositories: string[], wanted: string | undefined): { root: string } | { refusal: Activation } {
  if (wanted !== undefined) {
    return repositories.includes(wanted) ? { root: wanted } : { refusal: refused("This repository is not one of the project's.", repositories) };
  }
  const [only, ...more] = repositories;
  if (!only) return { refusal: refused('No folder of this project is in a git repository with a remote named origin.') };
  return more.length ? { refusal: refused('Choose the repository of the queue.', repositories) } : { root: only };
}

/** A queue that is on keeps its engine, and projects that share a repository have one: two would not see each other. */
function engineOf(deps: SwitchingDeps, projectId: string, root: string): EngineKind {
  const own = readSettings(deps.store, projectId);
  const id = own.enabled && own.repository === root ? projectId : sharers(deps, projectId, root).at(0);
  return id === undefined ? defaultEngine(deps.platform, deps.env) : (readSettings(deps.store, id).engine ?? 'git-mq');
}

interface Turn {
  repository: Repository;
  request: ActivationRequest;
  engine: EngineKind;
}

/** A choice that is left out is the one of the projects that share the repository. */
async function turnOn(deps: SwitchingDeps, projectId: string, { repository, request, engine }: Turn): Promise<Activation> {
  const { root } = repository;
  const others = sharers(deps, projectId, root);
  const shared = others.map((id) => readSettings(deps.store, id));
  const first = shared.at(0);
  const landing = request.landing ?? first?.landing ?? 'direct';
  const asked = request.strategy ?? first?.strategy ?? 'merge';
  const ours = shared.map((settings) => settings.written?.config).filter((config) => typeof config === 'string');
  const checkCommand = deps.checkCommand(projectId, root);
  const choice = { landing, strategy: asked, checkCommand, ours, engine, ...(deps.platform ? { platform: deps.platform } : {}) };
  const { written, warnings, target, strategy } = await setUp(deps, repository, choice);
  const kind = engine === 'native' ? { engine } : {};
  saveSettings(deps.store, projectId, { ...kind, enabled: true, repository: root, landing, strategy, target, written });
  share(deps, others, { ...kind, landing, strategy, target }, written);
  return { ok: true, repository: root, warnings };
}

export async function activate(deps: SwitchingDeps, projectId: string, request: ActivationRequest = {}): Promise<Activation> {
  const unsupported = queueUnsupportedReason(deps.platform);
  if (unsupported) return refused(unsupported);
  const picked = pick(await choices(deps, projectId), request.repository);
  if ('refusal' in picked) return picked.refusal;
  const { root } = picked;
  const engine = engineOf(deps, projectId, root);
  if (engine === 'git-mq' && !deps.program()) return refused('git-mq is needed for the merge queue and is not installed.');
  // A queue that is on is turned off first, so that what was written for the old choice goes.
  if (readSettings(deps.store, projectId).enabled) await deactivate(deps, projectId);
  try {
    const found = await repositoryOf(deps.git, root);
    if (!found) return refused('This repository is not there any more.');
    return await turnOn(deps, projectId, { repository: found, request, engine });
  } catch (err) {
    return refused(messageOf(err));
  }
}
