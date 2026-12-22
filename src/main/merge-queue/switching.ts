// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Turning a project's merge queue on and off. Projects that share a repository share its set-up: it is taken back when
// the last of them turns its queue off.

import { messageOf } from '../../common/unknown-values';
import { queueUnsupportedReason } from './engine';
import type { GuardDeps } from './guards';
import { repositoriesOf, repositoryOf } from './repositories';
import { forgetCursor, readSettings, saveSettings } from './settings';
import type { Landing, SettingsStore, Strategy, Written } from './settings';
import { setUp, tearDown } from './setup';

export interface ProjectFolders {
  id: string;
  folders: string[];
}

export interface SwitchingDeps extends GuardDeps {
  store: SettingsStore;
  projects: () => ProjectFolders[];
  /** The check command set for a repository of the project (the software factory's setting), '' when none. */
  checkCommand: (projectId: string, repository: string) => string;
  platform?: string;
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
  const project = deps.projects().find(one => one.id === projectId);
  return (await repositoriesOf(deps.git, project?.folders ?? [])).map(repository => repository.root);
}

/** Another project with the queue on for the same repository takes over what was written; true when there is one. */
function handOver(deps: SwitchingDeps, projectId: string, repository: string, written: Written): boolean {
  const other = deps.projects().find((project) => {
    const settings = readSettings(deps.store, project.id);
    return project.id !== projectId && settings.enabled && settings.repository === repository;
  });
  if (!other) return false;
  const settings = readSettings(deps.store, other.id);
  const own = settings.written;
  saveSettings(deps.store, other.id, {
    ...settings,
    written: {
      config: own?.config ?? written.config,
      exclude: (own?.exclude ?? false) || written.exclude,
      hooks: { ...written.hooks, ...own?.hooks },
    },
  });
  return true;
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
    return repositories.includes(wanted) ? { root: wanted } : { refusal: refused('This repository is not one of the project\'s.', repositories) };
  }
  const [only, ...more] = repositories;
  if (!only) return { refusal: refused('No folder of this project is in a git repository with a remote named origin.') };
  return more.length ? { refusal: refused('Choose the repository of the queue.', repositories) } : { root: only };
}

export async function activate(deps: SwitchingDeps, projectId: string, request: ActivationRequest = {}): Promise<Activation> {
  const unsupported = queueUnsupportedReason(deps.platform);
  if (unsupported) return refused(unsupported);
  if (!deps.program()) return refused('git-mq is needed for the merge queue and is not installed.');
  const picked = pick(await choices(deps, projectId), request.repository);
  if ('refusal' in picked) return picked.refusal;
  const { root } = picked;
  // A queue that is on is turned off first, so that what was written for the old choice goes.
  if (readSettings(deps.store, projectId).enabled) await deactivate(deps, projectId);
  const landing = request.landing ?? 'direct';
  const strategy = request.strategy ?? 'merge';
  try {
    const found = await repositoryOf(deps.git, root);
    if (!found) return refused('This repository is not there any more.');
    const { written, warnings } = await setUp(deps, found, { landing, strategy, checkCommand: deps.checkCommand(projectId, root) });
    saveSettings(deps.store, projectId, { enabled: true, repository: root, landing, strategy, written });
    return { ok: true, repository: root, warnings };
  } catch (err) {
    return refused(messageOf(err));
  }
}
