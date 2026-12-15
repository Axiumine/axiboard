// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's menus (menus/menus.ts), the cases menus.golden.test.tsx leaves out: a commit with no list of children,
// a remote address with no repository name, a custom pull request address with parts missing, and the file menu of a file
// already reviewed.
// Run: npx vitest run src/renderer/views/git-graph/menus/menus.coverage.test.tsx
import { expect, test } from 'vitest';
import { pageDeps } from '../page-deps';
import {
  gitGraphBuildFileMenu, gitGraphBuildPullRequestUrl, gitGraphCommitDropVisible, gitGraphParseRemoteUrl,
} from './menus';

test('a commit can be dropped only with one parent and exactly one child that is not a merge', () => {
  expect(gitGraphCommitDropVisible(null)).toBe(false);
  expect(gitGraphCommitDropVisible({ parents: [] } as never)).toBe(false);
  expect(gitGraphCommitDropVisible({ parents: ['p', 'q'] } as never)).toBe(false);
  expect(gitGraphCommitDropVisible({ parents: ['p'] } as never)).toBe(false);
  expect(gitGraphCommitDropVisible({ parents: ['p'], children: [{ parents: ['x'] }, { parents: ['y'] }] } as never)).toBe(false);
  expect(gitGraphCommitDropVisible({ parents: ['p'], children: [{ parents: ['x', 'y'] }] } as never)).toBe(false);
  expect(gitGraphCommitDropVisible({ parents: ['p'], children: [{ parents: ['x'] }] } as never)).toBe(true);
  expect(gitGraphCommitDropVisible({ parents: ['p'], children: [{}] } as never)).toBe(true);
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
  expect(gitGraphBuildPullRequestUrl(provider as never, {
    sourceRemoteUrl: 'https://github.com/me/shop.git', sourceRemoteName: 'fork', sourceBranch: 'feat',
    destRemoteUrl: 'https://github.com/acme/shop.git', destRemoteName: 'origin', destBranch: 'main',
  })).toBe('https://pr.example/fork/me/shop/feat?to=origin&o=acme&r=shop&b=main&x=$9');
  expect(gitGraphBuildPullRequestUrl(provider as never, {})).toBe('https://pr.example////?to=&o=&r=&b=&x=$9');
  expect(gitGraphBuildPullRequestUrl(null, {})).toBeNull();
  expect(gitGraphBuildPullRequestUrl({ kind: 'custom' }, {})).toBeNull();
});

test('the file menu says Mark as Reviewed for a file not reviewed yet, and Mark as Not Reviewed for one that is', () => {
  const calls: unknown[][] = [];
  const base = {
    file: { path: 'a.ts', absolutePath: '/r/a.ts', existsOnDisk: true, isWorkingTreeSide: true },
    onMarkFileReviewed: (...args: unknown[]) => { calls.push(args); },
  };
  const labels = (ctx: object) => gitGraphBuildFileMenu(ctx as never).filter(item => item.label).map(item => item.label);
  expect(labels({ ...base, codeReview: { reviewedPaths: new Set() } })).toContain('Mark as Reviewed');
  expect(labels({ ...base, codeReview: {} })).toContain('Mark as Reviewed');
  const reviewed = gitGraphBuildFileMenu({ ...base, codeReview: { reviewedPaths: new Set(['a.ts']) } });
  const item = reviewed.find(entry => entry.label === 'Mark as Not Reviewed');
  expect(item).toBeDefined();
  item?.onClick?.();
  expect(calls).toEqual([['a.ts', false]]);
  expect(labels(base)).not.toContain('Mark as Reviewed');
  expect(labels({})).toContain('View Diff');
});

test('the reset of a file to its revision is asked with the relative path, else the path', () => {
  const asked: Record<string, unknown>[] = [];
  const saved = pageDeps.gitGraphShowResetFileToRevisionDialog;
  pageDeps.gitGraphShowResetFileToRevisionDialog = ((params: Record<string, unknown>) => { asked.push(params); }) as never;
  try {
    const press = (file: object) => gitGraphBuildFileMenu({ projectId: 'p', folderPath: '/r', file: { isHistoricalSingleCommit: true, ...file } } as never)
      .find(item => item.id === 'resetFileToRevision')?.onClick?.();
    press({ path: 'a.ts', relativePath: 'dir/a.ts', revisionHash: 'h', revisionShortHash: 's' });
    press({ path: 'b.ts' });
  } finally {
    pageDeps.gitGraphShowResetFileToRevisionDialog = saved;
  }
  expect(asked.map(params => params.relativePath)).toEqual(['dir/a.ts', 'b.ts']);
  expect(asked[0]).toMatchObject({ projectId: 'p', folderPath: '/r', commitHash: 'h', commitShortHash: 's' });
});
