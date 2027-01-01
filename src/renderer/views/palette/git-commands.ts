// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command palette's Git commands of a project: the Git tab's views, and Commit, Pull, Push, Fetch, a new branch, Switch branch,
// Stash and a new worktree on one of its repositories (a second choice when it has several). Each goes through the dialog and the
// confirmations the Git tab has; Pull and Fetch, which have none there either, say how they went in a toast.
import { fieldsOf, isList, messageOf } from '../../../common/unknown-values';
import { gitCommitToast, openCommitDialog } from '../git-changes/commit-dialog';
import { gitGraphRefreshAfterCommit } from '../git-graph/data';
import { gitGraphShowCreateBranchDialog, gitGraphShowPushBranchDialog, gitGraphShowStashPushDialog } from '../git-graph/dialogs/dialogs';
import { gitGraphRunImmediateAction } from '../git-graph/menus/menus';
import { setProjectGitView } from '../git-workspace/workspace';
import { afterOverview } from '../overview/edit/leave';
import { showPageTab } from '../project-page/routing';
import { pathBasename } from '../projects/helpers';
import { defaultCreateHost, wtCreateDialog } from '../worktrees/worktrees-create-dialog';
import { wtHomeDir } from '../worktrees/worktrees-actions';
import { wtActions } from '../worktrees/wt-actions';
import type { PaletteCommand } from './palette-commands';

/** The project as these commands need it. */
export interface GitProject {
  id: string;
  name?: string;
  root: string;
}

/** A repository of the project, as getProjectGitInfo lists it. */
interface Repo {
  path: string;
  branch: string;
  head: string;
}

const VIEWS: [string, string][] = [
  ['history', 'History'],
  ['pulls', 'Pull Requests'],
  ['issues', 'Issues'],
  ['actions', 'Actions'],
  ['worktrees', 'Worktrees'],
  ['gitlab-mrs', 'GitLab Merge Requests'],
  ['gitlab-issues', 'GitLab Issues'],
  ['gitlab-pipelines', 'GitLab Pipelines'],
];

/** The project's Git repositories: the ones getProjectGitInfo says are, with their branch and HEAD. */
async function repositories(project: GitProject): Promise<Repo[]> {
  const answer = fieldsOf(await window.api.getProjectGitInfo(project.id));
  const listed = isList(answer.repositories) ? answer.repositories.map(fieldsOf) : [];
  return listed
    .filter((repo) => repo.git !== false && typeof repo.path === 'string')
    .map((repo) => ({
      path: String(repo.path),
      branch: typeof repo.branch === 'string' ? repo.branch : '',
      head: typeof repo.head === 'string' ? repo.head : '',
    }));
}

/** A command that acts on one repository of the project: its choices are the repositories. */
function onRepo(project: GitProject, id: string, label: string, act: (repo: Repo) => unknown): PaletteCommand {
  return {
    id: `git:${id}`,
    label,
    group: 'Git',
    keys: '',
    run: () => undefined,
    choices: async () =>
      (await repositories(project)).map((repo) => ({
        id: `git:${id}:${repo.path}`,
        label: pathBasename(repo.path),
        group: repo.branch,
        keys: '',
        transient: true,
        run: () => act(repo),
      })),
  };
}

/** What Pull or Fetch said: nothing when it went well, else why. */
async function failureOf(project: GitProject, repo: Repo, action: string, params: Record<string, unknown>): Promise<string> {
  try {
    const answer = await window.api.runGitGraphAction(project.id, repo.path, action, params);
    return answer?.ok === false ? (answer.error ?? 'It did not work.') : '';
  } catch (thrown) {
    return messageOf(thrown);
  }
}

/** Pull or Fetch through the Git graph's action, with the answer in a toast and History read again. */
async function runQuiet(project: GitProject, repo: Repo, [action, params, done]: [string, Record<string, unknown>, string]): Promise<void> {
  const error = await failureOf(project, repo, action, params);
  gitGraphRefreshAfterCommit(project.id);
  gitCommitToast(`${pathBasename(repo.path)}: ${error || done}`);
}

/** The local branches of a repository but the one checked out, each switched to at once. */
async function branchChoices(project: GitProject, repo: Repo): Promise<PaletteCommand[]> {
  const local = fieldsOf(await window.api.listWorktreeBranches(project.id, repo.path)).local;
  const names = (isList(local) ? local : []).map((branch) => fieldsOf(branch).name).filter((name): name is string => typeof name === 'string' && name !== repo.branch);
  const ctx = {
    projectId: project.id,
    folderPath: repo.path,
    refresh: () => {
      gitGraphRefreshAfterCommit(project.id);
    },
    onActionError: gitCommitToast,
  };
  return names.map((name) => ({
    id: `git:switch:${repo.path}:${name}`,
    label: name,
    group: 'Branch',
    keys: '',
    transient: true,
    run: () => gitGraphRunImmediateAction(ctx, 'checkoutBranchImmediate', { name }),
  }));
}

/** Switch branch: the second choice is the repository, the third its local branches. */
function switchBranch(project: GitProject): PaletteCommand {
  return {
    id: 'git:switch',
    label: 'Switch branch…',
    group: 'Git',
    keys: '',
    run: () => undefined,
    choices: async () =>
      (await repositories(project)).map((repo) => ({
        id: `git:switch:${repo.path}`,
        label: pathBasename(repo.path),
        group: repo.branch,
        keys: '',
        transient: true,
        run: () => undefined,
        choices: () => branchChoices(project, repo),
      })),
  };
}

export function gitCommands(project: GitProject): PaletteCommand[] {
  const ctx = (repo: Repo) => ({
    projectId: project.id,
    folderPath: repo.path,
    refresh: () => {
      gitGraphRefreshAfterCommit(project.id);
    },
  });
  const views = VIEWS.map(([view, label]): PaletteCommand => ({
    id: `git-view:${view}`,
    label: `Git: ${label}`,
    group: 'Git',
    keys: '',
    run: () => {
      afterOverview(() => {
        setProjectGitView(project, view);
        showPageTab(project, 'git');
      });
    },
  }));
  return [
    ...views,
    onRepo(project, 'commit', 'Commit…', (repo) => openCommitDialog({ projectId: project.id, repoPath: repo.path })),
    onRepo(project, 'pull', 'Pull', (repo) => runQuiet(project, repo, ['pullCurrentBranch', { expectedBranch: repo.branch }, 'pulled.'])),
    onRepo(project, 'fetch', 'Fetch', (repo) => runQuiet(project, repo, ['fetchAllRemotes', { prune: false, pruneTags: false }, 'fetched.'])),
    onRepo(project, 'push', 'Push…', async (repo) => {
      const remotes = await window.api.getGitGraphRemotes(project.id, repo.path);
      return gitGraphShowPushBranchDialog({ ...ctx(repo), name: repo.branch, remotes: isList(remotes) ? remotes.map((remote) => ({ name: String(fieldsOf(remote).name) })) : [] });
    }),
    onRepo(project, 'branch', 'Create branch…', (repo) => gitGraphShowCreateBranchDialog({ ...ctx(repo), commitHash: repo.head })),
    switchBranch(project),
    onRepo(project, 'stash', 'Stash…', (repo) => gitGraphShowStashPushDialog(ctx(repo))),
    {
      id: 'git:worktree',
      label: 'New worktree…',
      group: 'Git',
      keys: '',
      run: async () => {
        await wtActions().reload({ ...project });
        return wtCreateDialog({ ...project }, null, defaultCreateHost, wtHomeDir());
      },
    },
  ];
}
