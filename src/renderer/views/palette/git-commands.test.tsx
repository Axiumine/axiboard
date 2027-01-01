// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command palette's Git commands (git-commands.ts): the Git tab's views, and the actions on a repository of the project.
import { beforeEach, expect, test, vi } from 'vitest';

interface Ctx {
  refresh: () => void;
  onActionError?: (text: string) => void;
}
const h = vi.hoisted(() => ({ calls: [] as unknown[][], toasts: [] as string[], ctxs: [] as Ctx[], isUnsaved: false, held: [] as (() => void)[] }));
vi.mock('../git-changes/commit-dialog', () => ({
  gitCommitToast: (text: string) => {
    h.toasts.push(text);
  },
  openCommitDialog: (...args: unknown[]) => {
    h.calls.push(['commit', ...args]);
  },
}));
vi.mock('../git-graph/data', () => ({
  gitGraphRefreshAfterCommit: (id: string) => {
    h.calls.push(['refresh', id]);
  },
}));
vi.mock('../git-graph/dialogs/dialogs', () => ({
  gitGraphShowCreateBranchDialog: (params: Ctx) => {
    h.ctxs.push(params);
    h.calls.push(['branch', params]);
  },
  gitGraphShowPushBranchDialog: (params: Ctx) => {
    h.ctxs.push(params);
    h.calls.push(['push', params]);
  },
  gitGraphShowStashPushDialog: (params: Ctx) => {
    h.ctxs.push(params);
    h.calls.push(['stash', params]);
  },
}));
vi.mock('../git-graph/menus/menus', () => ({
  gitGraphRunImmediateAction: (ctx: Ctx, action: string, params: object) => {
    h.ctxs.push(ctx);
    h.calls.push(['immediate', ctx, action, params]);
  },
}));
vi.mock('../git-workspace/workspace', () => ({
  setProjectGitView: (_project: unknown, view: string) => {
    h.calls.push(['view', view]);
  },
}));
vi.mock('../overview/edit/leave', () => ({
  afterOverview: (go: () => void) => {
    if (h.isUnsaved) h.held.push(go);
    else go();
  },
}));
vi.mock('../project-page/routing', () => ({
  showPageTab: (_project: unknown, tab: string) => {
    h.calls.push(['tab', tab]);
  },
}));
vi.mock('../worktrees/worktrees-create-dialog', () => ({
  defaultCreateHost: 'host',
  wtCreateDialog: (...args: unknown[]) => {
    h.calls.push(['worktree', ...args.slice(1)]);
  },
}));
vi.mock('../worktrees/worktrees-actions', () => ({ wtHomeDir: () => '/home' }));
vi.mock('../worktrees/wt-actions', () => ({
  wtActions: () => ({
    reload: () => {
      h.calls.push(['reload']);
      return Promise.resolve();
    },
  }),
}));

import { must } from '../../../../testing/dom-query';
import type { PaletteCommand } from './palette-commands';
import { gitCommands } from './git-commands';

const project = { id: 'p1', root: '/work/shop' };
const REPOS = [{ path: '/work/shop', git: true, branch: 'main', head: 'abc123' }, { path: '/work/api', branch: 'dev' }, { path: '/work/notes', git: false }, { path: 7 }, { path: '/work/docs' }];
const api = {
  getProjectGitInfo: vi.fn((): Promise<{ ok: boolean; repositories: unknown[] } | null> => Promise.resolve({ ok: true, repositories: REPOS })),
  runGitGraphAction: vi.fn((): Promise<{ ok?: boolean; error?: string }> => Promise.resolve({ ok: true })),
  getGitGraphRemotes: vi.fn((): Promise<{ name: string }[] | null> => Promise.resolve([{ name: 'origin' }])),
  // As list-worktree-branches answers: each branch with its head and upstream.
  listWorktreeBranches: vi.fn((): Promise<{ local?: unknown[] }> => Promise.resolve({ local: [{ name: 'main', head: 'abc123', upstream: 'origin/main' }, { name: 'feature', head: 'def456', upstream: '' }, { name: 3 }, null] })),
};
const command = (label: string) => must(gitCommands(project).find((each) => each.label === label));
const choices = async (each: PaletteCommand) => must(each.choices)();
const firstRepo = async (label: string) => must((await choices(command(label)))[0]);

beforeEach(() => {
  h.calls = [];
  h.toasts = [];
  h.ctxs = [];
  Object.assign(window, { api });
  vi.clearAllMocks();
});

test('the views of the Git tab', () => {
  const views = gitCommands(project).filter((each) => each.id.startsWith('git-view:'));
  expect(views.map((each) => each.label)).toEqual(['Git: History', 'Git: Pull Requests', 'Git: Issues', 'Git: Actions', 'Git: Worktrees', 'Git: GitLab Merge Requests', 'Git: GitLab Issues', 'Git: GitLab Pipelines']);
  must(views[1]).run();
  expect(h.calls).toEqual([
    ['view', 'pulls'],
    ['tab', 'git'],
  ]);
  // An Overview that is not saved is asked about first: until then the view stays the one it was.
  Object.assign(h, { calls: [], isUnsaved: true });
  must(views[2]).run();
  expect(h.calls).toEqual([]);
  must(h.held[0])();
  expect(h.calls).toEqual([
    ['view', 'issues'],
    ['tab', 'git'],
  ]);
  h.isUnsaved = false;
});

test('the repositories are the second choice: the Git ones, by name, with their branch', async () => {
  expect(command('Commit…').run()).toBeUndefined();
  const repos = await choices(command('Commit…'));
  expect(repos.map((repo) => [repo.label, repo.group, repo.transient])).toEqual([
    ['shop', 'main', true],
    ['api', 'dev', true],
    ['docs', '', true],
  ]);
  api.getProjectGitInfo.mockResolvedValueOnce(null);
  expect(await choices(command('Commit…'))).toEqual([]);
});

test('Commit, a new branch and Stash open their dialogs on the repository; Push with its remotes', async () => {
  await (await firstRepo('Commit…')).run();
  await (await firstRepo('Create branch…')).run();
  await (await firstRepo('Stash…')).run();
  await (await firstRepo('Push…')).run();
  api.getGitGraphRemotes.mockResolvedValueOnce(null);
  await (await firstRepo('Push…')).run();
  const [commit, branch, stash, push, pushNone] = h.calls;
  expect(commit).toEqual(['commit', { projectId: 'p1', repoPath: '/work/shop' }]);
  expect(branch).toEqual(['branch', expect.objectContaining({ projectId: 'p1', folderPath: '/work/shop', commitHash: 'abc123' })]);
  expect(stash).toEqual(['stash', expect.objectContaining({ folderPath: '/work/shop' })]);
  expect(push).toEqual(['push', expect.objectContaining({ name: 'main', remotes: [{ name: 'origin' }] })]);
  expect(pushNone).toEqual(['push', expect.objectContaining({ remotes: [] })]);
  must(h.ctxs[2]).refresh();
  expect(h.calls.at(-1)).toEqual(['refresh', 'p1']);
});

test('Pull and Fetch say how they went, and History is read again', async () => {
  await (await firstRepo('Pull')).run();
  api.runGitGraphAction.mockResolvedValueOnce({ ok: false, error: 'diverged' }).mockResolvedValueOnce({ ok: false }).mockRejectedValueOnce(new Error('offline'));
  await (await firstRepo('Fetch')).run();
  await (await firstRepo('Pull')).run();
  await (await firstRepo('Fetch')).run();
  expect(api.runGitGraphAction.mock.calls[0]).toEqual(['p1', '/work/shop', 'pullCurrentBranch', { expectedBranch: 'main' }]);
  expect(api.runGitGraphAction.mock.calls[1]).toEqual(['p1', '/work/shop', 'fetchAllRemotes', { prune: false, pruneTags: false }]);
  expect(h.toasts).toEqual(['shop: pulled.', 'shop: diverged', 'shop: It did not work.', 'shop: offline']);
  expect(h.calls.filter((call) => call[0] === 'refresh')).toHaveLength(4);
});

test('Switch branch: the repository, then its other local branches, switched to at once', async () => {
  expect(command('Switch branch…').run()).toBeUndefined();
  const repo = await firstRepo('Switch branch…');
  expect(repo.run()).toBeUndefined();
  const branches = await choices(repo);
  expect(branches.map((branch) => branch.label)).toEqual(['feature']);
  await must(branches[0]).run();
  const [, , action, params] = must(h.calls.find((call) => call[0] === 'immediate'));
  expect([action, params]).toEqual(['checkoutBranchImmediate', { name: 'feature' }]);
  const ctx = must(h.ctxs[0]);
  ctx.refresh();
  must(ctx.onActionError)('dirty tree');
  expect(h.toasts).toEqual(['dirty tree']);
  api.listWorktreeBranches.mockResolvedValueOnce({});
  expect(await choices(repo)).toEqual([]);
});

test('a new worktree: the Worktrees tab read first, then its dialog', async () => {
  await command('New worktree…').run();
  expect(h.calls).toEqual([['reload'], ['worktree', null, 'host', '/home']]);
});
