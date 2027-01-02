// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop palette's Git commands of the project in front: Commit…, Pull, Push…, Fetch, Create branch…, Switch
// branch…, Stash… and New worktree…, each on a repository of it, asked which where it has several. What has a dialog
// opens in Changes (asked.ts) or in Worktrees; the rest runs at once, and says how it went, as on the desktop. New
// worktree… is of the project where the user is, as every New of the palette.
import { expectedBranch, pullError } from '@axiboard/shared/git-commit';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import { useCommands } from '../../ui/command-registry';
import type { Dialogs, FrontProps, Navigation } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import type { Command } from '../../ui/palette-model';
import { plainText } from '../../ui/plain-text';
import type { Link } from '../../link/link';
import { repoName } from './changes-rows';
import { attempt, refused } from './failure';

interface Asking {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly projectId: string;
}

interface Act {
  readonly id: string;
  readonly label: string;
  readonly run: (asking: Asking, repo: Repository) => unknown;
}

const opened =
  (act: string) =>
  ({ navigation, projectId }: Asking, repo: Repository): void =>
    navigation.open('git.changes', { projectId, folder: repo.path, focusOn: { act, repo: repo.path } });

/** Runs an action of the graph on the repository; what it refuses is thrown. */
async function graphAction({ link, projectId }: Asking, repo: Repository, { actionId, params }: { actionId: string; params: Record<string, unknown> }): Promise<void> {
  refused(await link.request('run-git-graph-action', projectId, repo.path, actionId, params));
}

/** The Pull of the History and the Changes (sync.ts): the graph's own action of it is not one this door takes. */
async function pull({ link, projectId }: Asking, repo: Repository): Promise<void> {
  const error = pullError(await link.request('pull-project-git-branch', projectId, repo.path, expectedBranch(repo)));
  if (error) throw new Error(error);
}

/** Pull or Fetch, which have no dialog on the desktop either: they say how they went. */
async function quietly({ dialogs }: Asking, repo: Repository, send: () => Promise<void>, done: string): Promise<void> {
  const name = plainText(repoName(repo));
  if (await attempt(dialogs, name, send)) dialogs.notice(`${name}: ${done}`);
}

/** The local branches but the one checked out; the one picked is switched to at once. */
async function switchBranch(asking: Asking, repo: Repository): Promise<void> {
  const { link, dialogs, projectId } = asking;
  await attempt(dialogs, 'Switch branch', async () => {
    const { local } = refused(await link.request('list-worktree-branches', projectId, repo.path));
    const choices = local.filter(({ name }) => name !== repo.branch).map(({ name }) => ({ id: name, title: plainText(name) }));
    const name = await dialogs.pick({ title: 'Switch branch', choices });
    if (name !== null) await graphAction(asking, repo, { actionId: 'checkoutBranchImmediate', params: { name } });
  });
}

const ACTS: readonly Act[] = [
  { id: 'commit', label: 'Commit…', run: opened('commit') },
  { id: 'pull', label: 'Pull', run: (asking, repo) => quietly(asking, repo, () => pull(asking, repo), 'pulled.') },
  { id: 'fetch', label: 'Fetch', run: (asking, repo) => quietly(asking, repo, () => graphAction(asking, repo, { actionId: 'fetchAllRemotes', params: { prune: false, pruneTags: false } }), 'fetched.') },
  { id: 'push', label: 'Push…', run: opened('push') },
  { id: 'branch', label: 'Create branch…', run: opened('branch') },
  { id: 'switch', label: 'Switch branch…', run: switchBranch },
  { id: 'stash', label: 'Stash…', run: opened('stash') },
  { id: 'worktree', label: 'New worktree…', run: ({ navigation, projectId }, repo) => navigation.open('worktrees.list', { projectId, focusOn: { create: repo.path } }) },
];

/** The project's repository to act on: its only one, else the one picked; none when it has none or the choice is left. */
async function repositoryOf({ link, dialogs, projectId }: Asking, title: string): Promise<Repository | undefined> {
  const repos = (refused(await link.request('get-project-git-info', projectId)).repositories ?? []).filter((repo) => repo.git);
  if (!repos.length) dialogs.notice('This project has no Git repository', 'error');
  if (repos.length < 2) return repos[0];
  const choices = repos.map((repo) => ({ id: repo.path, title: plainText(repoName(repo)), detail: plainText(repo.branch ?? '') }));
  const path = await dialogs.pick({ title, choices });
  return repos.find((repo) => repo.path === path);
}

async function run(asking: Asking, { label, run: act }: Act): Promise<void> {
  await attempt(asking.dialogs, 'Git', async () => {
    const repo = await repositoryOf(asking, label);
    if (repo) await act(asking, repo);
  });
}

export function GitFront({ target, data, where = target }: FrontProps): null {
  const { link, dialogs, navigation } = useShell();
  const commandOf = (act: Act): Command[] => {
    const at = act.id === 'worktree' ? where : target;
    const project = data.projects.find((one) => one.id === at.projectId);
    if (!project) return [];
    return [{ id: `git:${act.id}`, label: act.label, group: `Git · ${project.name}`, run: () => void run({ link, dialogs, navigation, projectId: project.id }, act) }];
  };
  useCommands(ACTS.flatMap(commandOf));
  return null;
}
