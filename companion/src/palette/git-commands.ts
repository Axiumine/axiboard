// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The palette's Git commands of the project in front, as the desktop's palette has them: its views, then what acts on one of
// its repositories, which is the second choice.
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { pushAction, type GraphAction } from '@/git/actions';
import { sliceInfo, type GraphData } from '@/git/multi-history';
import { pullBranch, refreshRepo } from '@/git/stage-requests';
import { queryClient } from '@/remote/query';
import { useProjectUiStore } from '@/projects/ui-store';
import { request } from '@/store/connection';
import { GIT_VIEW_LABELS } from '@axiboard/shared/git-views';
import type { Branches, GitInfo } from '@axiboard/shared/remote/dto-git';
import { command, type PaletteCommand } from './command';

/** A push, a pull or a fetch may take as long as a large repository takes. */
const ACTION_TIMEOUT_MS = 10 * 60_000;
const VIEWS = ['history', 'worktrees', 'pulls', 'issues', 'actions'] as const;

type Repo = { path: string; branch: string };
type Project = { id: string; select: (tab: 'git') => void };

const nameOf = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

async function repositories(projectId: string): Promise<Repo[]> {
  const info = await request<GitInfo>('get-project-git-info', [projectId]);
  return (info.repositories ?? []).filter((repo) => !repo.error).map((repo) => ({ path: repo.path, branch: repo.branch ?? '' }));
}

/** Says why something did not work; the repository is read again either way. */
async function attempt(projectId: string, folder: string, title: string, action: () => Promise<string | null | undefined>): Promise<void> {
  try {
    const error = await action();
    if (error) Alert.alert(title, error);
  } catch (err) {
    Alert.alert(title, (err as Error).message);
  } finally {
    refreshRepo(queryClient, projectId, folder).catch(() => {});
  }
}

function runAction(projectId: string, folder: string, action: Pick<GraphAction, 'label' | 'actionId' | 'params'>): Promise<void> {
  return attempt(projectId, folder, action.label, async () => (await request<{ error?: string }>('run-git-graph-action', [projectId, folder, action.actionId, action.params], { timeoutMs: ACTION_TIMEOUT_MS }))?.error);
}

/** What the repository's history says of its branches: the commit it is on and what its branch tracks. */
async function headOf(projectId: string, folder: string) {
  return sliceInfo(await request<GraphData>('get-project-git-graph', [projectId, folder, { limit: 1, branches: 'all' }]));
}

async function push(projectId: string, repo: Repo): Promise<void> {
  const [info, remotes] = await Promise.all([headOf(projectId, repo.path), request<{ remotes?: { name: string }[] }>('get-git-graph-remotes', [projectId, repo.path])]);
  const branch = info.currentBranch;
  const action = branch
    ? pushAction(
        branch,
        info.upstreams[branch],
        (remotes.remotes ?? []).map((remote) => remote.name),
      )
    : null;
  if (!action) return Alert.alert('Push', 'There is no branch to push here, or no remote to push it to.');
  Alert.alert(`${action.label}?`, nameOf(repo.path), [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Push', onPress: () => void runAction(projectId, repo.path, action) },
  ]);
}

function stash(projectId: string, repo: Repo): void {
  Alert.alert('Stash the changes?', `Every change of ${nameOf(repo.path)}, the new files too, is put aside.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Stash', onPress: () => void runAction(projectId, repo.path, { label: 'Stash', actionId: 'stashPush', params: { includeUntracked: true } }) },
  ]);
}

async function createBranch(projectId: string, repo: Repo, name: string): Promise<void> {
  const commit = (await headOf(projectId, repo.path)).headHash;
  if (!commit) return Alert.alert('New branch', 'This repository has no commit yet.');
  await runAction(projectId, repo.path, { label: 'New branch', actionId: 'createBranch', params: { commit, checkOut: true, name } });
}

async function branchChoices(projectId: string, repo: Repo): Promise<PaletteCommand[]> {
  const answer = await request<Partial<Branches>>('list-worktree-branches', [projectId, repo.path]);
  return (answer.local ?? []).filter(({ name }) => name !== repo.branch).map(({ name }) => command(`git:switch:${repo.path}:${name}`, name, 'Branch', () => void runAction(projectId, repo.path, { label: `Check out ${name}`, actionId: 'checkoutBranchImmediate', params: { name } })));
}

/** A command that acts on one repository of the project: its choices are the repositories. */
function onRepo(projectId: string, id: string, label: string, choice: (repo: Repo) => Partial<PaletteCommand>): PaletteCommand {
  return {
    ...command(`git:${id}`, label, 'Git', () => {}),
    choices: async () => (await repositories(projectId)).map((repo) => ({ ...command(`git:${id}:${repo.path}`, nameOf(repo.path), repo.branch, () => {}), ...choice(repo) })),
  };
}

export function gitCommands({ id, select }: Project): PaletteCommand[] {
  const views = VIEWS.map((view) =>
    command(`git-view:${view}`, `Git: ${GIT_VIEW_LABELS[view]}`, 'Git', () => {
      useProjectUiStore.getState().patch(id, { gitView: view });
      select('git');
    }),
  );
  return [
    ...views,
    command('git:commit', 'Git: Commit…', 'Git', () => router.push({ pathname: '/git', params: { projectId: id } })),
    onRepo(id, 'pull', 'Git: Pull', (repo) => ({ run: () => void attempt(id, repo.path, 'Pull', () => pullBranch(id, repo.path, repo.branch)) })),
    onRepo(id, 'fetch', 'Git: Fetch', (repo) => ({ run: () => void runAction(id, repo.path, { label: 'Fetch', actionId: 'fetchAllRemotes', params: { prune: false, pruneTags: false } }) })),
    onRepo(id, 'push', 'Git: Push…', (repo) => ({ run: () => void push(id, repo).catch((err: Error) => Alert.alert('Push', err.message)) })),
    onRepo(id, 'branch', 'Git: Create branch…', (repo) => ({ ask: { title: 'Branch name', run: (name) => void createBranch(id, repo, name).catch((err: Error) => Alert.alert('New branch', err.message)) } })),
    onRepo(id, 'switch', 'Git: Switch branch…', (repo) => ({ choices: () => branchChoices(id, repo) })),
    onRepo(id, 'stash', 'Git: Stash…', (repo) => ({ run: () => stash(id, repo) })),
    command('git:worktree', 'Git: New worktree…', 'Git', () => router.push({ pathname: '/worktrees/new', params: { projectId: id } })),
  ];
}
