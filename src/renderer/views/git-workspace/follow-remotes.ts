// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Another remote was chosen for a repository, in any view, window or phone: what each view of the Git tab had read of it is
// of the other one, and is dropped. The view on screen reads it again. Only islands/index.tsx imports this module.
import type { ForgeName } from '../../../../shared/src/remote/dto-overview';
import { optionalApi } from '../../state/optional-api';
import { actTabState } from '../actions/tab/controller';
import { gitlabTabState } from '../gitlab/model';
import { issuesTabState } from '../issues/model';
import { prTabState } from '../pull-requests/tab';
import { loadChosenRemotes, noteRemote } from './chosen-remotes';
import { redrawGitWorkspace } from './workspace';

type Repos = Map<string, { remote?: string | null }>;

const heldFor = (service: ForgeName, projectId: string): Repos[] =>
  (service === 'gitlab' ? [gitlabTabState(projectId).repos] : [prTabState(projectId).repos, issuesTabState(projectId).repos, actTabState(projectId).repos]);

function follow(projectId: string, service: ForgeName, path: string, remote: string): void {
  noteRemote({ projectId, service, path, remote });
  const isOther = (repos: Repos): boolean => repos.has(path) && repos.get(path)?.remote !== remote;
  const dropped = heldFor(service, projectId).filter(isOther);
  for (const repos of dropped) repos.delete(path);
  if (dropped.length) redrawGitWorkspace(projectId);
}

export function installChosenRemotes(): void {
  optionalApi()?.onChosenRemoteChanged?.(follow);
  loadChosenRemotes().catch((error: unknown) => { console.warn('[git] the chosen remotes could not be read:', error); });
}
