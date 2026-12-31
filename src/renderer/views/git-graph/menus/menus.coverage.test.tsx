// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's menus (menus/menus.ts), the cases menus.golden.test.tsx leaves out: a commit with no list of children,
// a remote address with no repository name, a custom pull request address with parts missing, and the file menu of a file
// already reviewed.
// Run: npx vitest run src/renderer/views/git-graph/menus/menus.coverage.test.tsx
import { expect, test, vi } from 'vitest';
import { pageDeps } from '../page-deps';
vi.mock('../../knowledge/links', async (original) => ({ ...(await original<object>()), knGitMenuItems: () => [] }));

import { gitGraphBuildCommitMenu, gitGraphBuildFileMenu, gitGraphBuildPullRequestUrl, gitGraphCommitDropVisible, gitGraphParseRemoteUrl, gitGraphSuggestNextTagName } from './menus';
import type { GgFile, MenuCtx } from './menus';
import { wireGitGraph } from '../../../app/wire/git-graph';
import { wireProjectPage } from '../../../app/wire/project-page';
import { wireShell } from '../../../app/wire/shell';
import { unchecked } from '../../../../../testing/stand-in';

wireProjectPage();
wireShell();

wireGitGraph();

test('a commit can be dropped only with one parent and exactly one child that is not a merge', () => {
  expect(gitGraphCommitDropVisible(null)).toBe(false);
  expect(gitGraphCommitDropVisible({ parents: [] })).toBe(false);
  expect(gitGraphCommitDropVisible({ parents: ['p', 'q'] })).toBe(false);
  expect(gitGraphCommitDropVisible({ parents: ['p'] })).toBe(false);
  expect(gitGraphCommitDropVisible({ parents: ['p'], children: [{ parents: ['x'] }, { parents: ['y'] }] })).toBe(false);
  expect(gitGraphCommitDropVisible({ parents: ['p'], children: [{ parents: ['x', 'y'] }] })).toBe(false);
  expect(gitGraphCommitDropVisible({ parents: ['p'], children: [{ parents: ['x'] }] })).toBe(true);
  expect(gitGraphCommitDropVisible({ parents: ['p'], children: [{}] })).toBe(true);
});

test('the next tag is one past the highest number, of the names that are one line each', () => {
  expect(gitGraphSuggestNextTagName(['v2.0', 'v9\n', 'v10\nrc', null])).toBe('v3.0');
  expect(gitGraphSuggestNextTagName(['1\r2'])).toBe('');
});

test('a remote address gives its host, owner and repository, and an address that is only a slash has no repository', () => {
  expect(gitGraphParseRemoteUrl('https://github.com/acme/shop.git')).toEqual({ host: 'github.com', owner: 'acme', repo: 'shop' });
  expect(gitGraphParseRemoteUrl('git@gitlab.com:group/sub/shop')).toEqual({ host: 'gitlab.com', owner: 'group/sub', repo: 'shop' });
  expect(gitGraphParseRemoteUrl('git@host:/')).toEqual({ host: 'host', owner: '', repo: '' });
  expect(gitGraphParseRemoteUrl('not a url')).toBeNull();
  expect(gitGraphParseRemoteUrl('')).toBeNull();
  expect(gitGraphParseRemoteUrl(null)).toBeNull();
});

test('a custom pull request address fills its numbered parts, and a part the remotes lack is empty, and a number past eight stays as it is', () => {
  const provider = { kind: 'custom', templateUrl: 'https://pr.example/$1/$2/$3/$4?to=$5&o=$6&r=$7&b=$8&x=$9' };
  expect(
    gitGraphBuildPullRequestUrl(provider, {
      sourceRemoteUrl: 'https://github.com/me/shop.git',
      sourceRemoteName: 'fork',
      sourceBranch: 'feat',
      destRemoteUrl: 'https://github.com/acme/shop.git',
      destRemoteName: 'origin',
      destBranch: 'main',
    }),
  ).toBe('https://pr.example/fork/me/shop/feat?to=origin&o=acme&r=shop&b=main&x=$9');
  expect(gitGraphBuildPullRequestUrl(provider, {})).toBe('https://pr.example////?to=&o=&r=&b=&x=$9');
  expect(gitGraphBuildPullRequestUrl(null, {})).toBeNull();
  expect(gitGraphBuildPullRequestUrl({ kind: 'custom' }, {})).toBeNull();
});

test('the file menu says Mark as Reviewed for a file not reviewed yet, and Mark as Not Reviewed for one that is', () => {
  const calls: unknown[][] = [];
  const base = {
    file: { path: 'a.ts', absolutePath: '/r/a.ts', existsOnDisk: true, isWorkingTreeSide: true },
    onMarkFileReviewed: (...args: unknown[]) => {
      calls.push(args);
    },
  };
  const labels = (ctx: MenuCtx) =>
    gitGraphBuildFileMenu(ctx)
      .filter((item) => item.label)
      .map((item) => item.label);
  expect(labels({ ...base, codeReview: { reviewedPaths: new Set() } })).toContain('Mark as Reviewed');
  expect(labels({ ...base, codeReview: {} })).toContain('Mark as Reviewed');
  const reviewed = gitGraphBuildFileMenu({ ...base, codeReview: { reviewedPaths: new Set(['a.ts']) } });
  const item = reviewed.find((entry) => entry.label === 'Mark as Not Reviewed');
  expect(item).toBeDefined();
  item?.onClick?.();
  expect(calls).toEqual([['a.ts', false]]);
  expect(labels(base)).not.toContain('Mark as Reviewed');
  expect(labels({})).toContain('View Diff');
});

test('the reset of a file to its revision is asked with the relative path, else the path', () => {
  const asked: Record<string, unknown>[] = [];
  const saved = pageDeps.gitGraphShowResetFileToRevisionDialog;
  Object.assign(pageDeps, {
    gitGraphShowResetFileToRevisionDialog: (params: Record<string, unknown>) => {
      asked.push(params);
    },
  });
  try {
    const press = (file: Partial<GgFile>) =>
      gitGraphBuildFileMenu({ projectId: 'p', folderPath: '/r', file: { isHistoricalSingleCommit: true, path: '', ...file } })
        .find((item) => item.id === 'resetFileToRevision')
        ?.onClick?.();
    press({ path: 'a.ts', relativePath: 'dir/a.ts', revisionHash: 'h', revisionShortHash: 's' });
    press({ path: 'b.ts' });
  } finally {
    pageDeps.gitGraphShowResetFileToRevisionDialog = saved;
  }
  expect(asked.map((params) => params.relativePath)).toEqual(['dir/a.ts', 'b.ts']);
  expect(asked[0]).toMatchObject({ projectId: 'p', folderPath: '/r', commitHash: 'h', commitShortHash: 's' });
});

test('the menu of a commit that is the tip of a branch copies the name of that branch', () => {
  const write = vi.fn();
  window.api = unchecked<typeof window.api>({ writeClipboard: write });
  const ctx = unchecked<MenuCtx>({ projectId: 'p', folderPath: '/r', commit: { hash: 'abc', shortHash: 'abc', subject: 's', parents: [] }, branchName: 'feat/discount' });
  const item = gitGraphBuildCommitMenu(ctx).find((one) => one.id === 'copyBranchName');
  item?.onClick?.();
  expect(write).toHaveBeenCalledWith('feat/discount');
});
