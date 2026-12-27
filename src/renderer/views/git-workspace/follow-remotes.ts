// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Another remote was chosen for a repository, in any view, window or phone: what each view of the Git tab had read of it is
// of the other one, and is dropped. The view on screen reads it again. A view where something is being written of the
// repository stays on the remote it is of, until that is sent or closed. Only islands/index.tsx imports this module.
import type { ChosenRemote } from '../../../../shared/src/remote/dto-overview';
import { optionalApi } from '../../state/optional-api';
import { actTabState } from '../actions/tab/controller';
import { gitlabTabState, type RepoStatus } from '../gitlab/model';
import { issuesDataFor } from '../gitlab/issues/model';
import { mrsDataOf } from '../gitlab/mrs/controller';
import { issuesTabState } from '../issues/model';
import { prTabState } from '../pull-requests/tab';
import { loadChosenRemotes, noteRemote } from './chosen-remotes';
import { isWritingIn, isWritingPull } from './typed-text';
import { projectGitView, redrawGitWorkspace } from './workspace';

/** What a view holds of the repository, when it has read it from another remote than the chosen one. */
interface Held {
  isShown: boolean;
  isWriting: boolean;
  drop: () => void;
  /** It goes on with the remote it was read from, whatever is chosen. */
  stay: () => void;
}

interface Repo {
  remote: string | null;
}

interface View<R extends Repo> {
  isShown: boolean;
  repos: Map<string, R>;
  isWriting: (repo: R) => boolean;
  /** The remote in use where none was chosen; null when it is not known yet. */
  usual?: (repo: R) => string | null;
}

function heldIn<R extends Repo>({ isShown, repos, isWriting, usual }: View<R>, { path, remote }: ChosenRemote): Held[] {
  const repo = repos.get(path);
  if (!repo) return [];
  const inUse = repo.remote ?? usual?.(repo) ?? null;
  if (inUse === remote) return [];
  return [
    {
      isShown,
      isWriting: isWriting(repo),
      drop: () => {
        repos.delete(path);
      },
      stay: () => {
        repo.remote = inUse;
      },
    },
  ];
}

const usualOnGitlab = ({ status }: RepoStatus): string | null => (status?.state === 'ready' ? status.target.remote : null);

function heldFor(choice: ChosenRemote): Held[] {
  const { service, projectId, path } = choice;
  const shown = projectGitView(projectId);
  if (service === 'gitlab') {
    const isWriting = (): boolean => isWritingIn(issuesDataFor(projectId, path)) || isWritingIn(mrsDataOf(projectId, path));
    return heldIn({ isShown: shown.startsWith('gitlab-'), repos: gitlabTabState(projectId).repos, isWriting, usual: usualOnGitlab }, choice);
  }
  return [
    ...heldIn({ isShown: shown === 'pulls', repos: prTabState(projectId).repos, isWriting: isWritingPull }, choice),
    ...heldIn({ isShown: shown === 'issues', repos: issuesTabState(projectId).repos, isWriting: ({ page, ...data }) => isWritingIn({ ...data, view: page }) }, choice),
    ...heldIn({ isShown: shown === 'actions', repos: actTabState(projectId).repos, isWriting: () => false }, choice),
  ];
}

/** False when a view stays behind: something is being written there. */
function followIn(choice: ChosenRemote): boolean {
  const held = heldFor(choice);
  const behind = held.filter(({ isWriting }) => isWriting);
  const others = held.filter(({ isWriting }) => !isWriting);
  for (const { stay } of behind) stay();
  for (const { drop } of others) drop();
  if (others.some(({ isShown }) => isShown)) redrawGitWorkspace(choice.projectId);
  return behind.length === 0;
}

/** How often the views that stayed behind are looked at: nothing tells that a text was sent or closed. */
const CHECK_MS = 1000;
const waiting = new Map<string, ChosenRemote>();
let checking: ReturnType<typeof setInterval> | null = null;

function followWaiting(): void {
  for (const [key, choice] of waiting) if (followIn(choice)) waiting.delete(key);
  if (waiting.size || !checking) return;
  clearInterval(checking);
  checking = null;
}

function follow(choice: ChosenRemote): void {
  noteRemote(choice);
  const key = [choice.service, choice.projectId, choice.path].join('\n');
  // One it waited for before is not the chosen one any more.
  waiting.delete(key);
  if (followIn(choice)) return;
  waiting.set(key, choice);
  checking ??= setInterval(followWaiting, CHECK_MS);
}

export function installChosenRemotes(): void {
  optionalApi()?.onChosenRemoteChanged?.((projectId, service, path, remote) => {
    follow({ projectId, service, path, remote });
  });
  loadChosenRemotes().catch((error: unknown) => {
    console.warn('[git] the chosen remotes could not be read:', error);
  });
}
