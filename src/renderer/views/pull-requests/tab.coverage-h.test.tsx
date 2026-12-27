// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// tab.tsx, how the pull requests are read (no page drawn): the repositories of a project, and the
// diffs GitHub gave no patch for.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { prLoadRepositories, prReadTextDiff, prRepoPaths, prSameSet, prTextDiffQueue } from './tab';
import type { Project } from './tab';
import { pageDeps, pageHas } from './page-deps';
import { REPO_A, REPO_B, installSeams, settle } from '../../../../testing/pull-requests-tab-coverage-kit';
import type { Seams } from '../../../../testing/pull-requests-tab-coverage-kit';
import { unchecked } from '../../../../testing/stand-in';

let seams: Seams | null = null;

/** A project with these repositories, on a page with its seams. */
function projectOf(repos: string[]): Project {
  const project: Project = { id: 'tab-h', root: repos.at(0) ?? '', folders: repos.map((path) => ({ path })) };
  seams = installSeams(project, repos);
  return project;
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  seams?.restore();
  seams = null;
  vi.restoreAllMocks();
});

describe('the repositories of a project', () => {
  test('without the Git Graph they are the root and the folders, each once; with it, its list', () => {
    const project: Project = { id: 'paths', root: '/r', folders: [{ path: '/r' }, { path: '/x' }, { path: '/x' }, { path: '' }] };
    pageHas.gitGraph = false;
    try {
      expect(prRepoPaths(project)).toEqual(['/r', '/x']);
      expect(prRepoPaths({ id: 'p' })).toEqual([]);
      expect(prRepoPaths({ id: 'p', root: '/only' })).toEqual(['/only']);
    } finally {
      pageHas.gitGraph = true;
    }
    vi.spyOn(pageDeps, 'gitGraphRepoList').mockReturnValue([{ path: '/g1' }, { path: '/g2' }]);
    expect(prRepoPaths(project)).toEqual(['/g1', '/g2']);
  });

  test('two lists are the same set whatever their order', () => {
    expect(prSameSet(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(prSameSet(['a', 'b'], ['a', 'c'])).toBe(false);
    expect(prSameSet(['a'], ['a', 'b'])).toBe(false);
    expect(prSameSet([], [])).toBe(true);
  });

  test('they are read from the Git Graph and sorted as it sorts them, or from the folders without it', async () => {
    const project = projectOf([REPO_A, REPO_B]);
    const sort = vi.spyOn(pageDeps, 'gitGraphSortRepositories').mockImplementation((list) => [...list].reverse());
    const state: { repositories: { path: string }[] | null } = { repositories: null };
    await prLoadRepositories(project, state);
    expect(state.repositories?.map((repo) => repo.path)).toEqual([REPO_B, REPO_A]);
    expect(sort).toHaveBeenCalledWith(expect.anything(), 'attachmentOrder');
    pageHas.gitGraph = false;
    try {
      await prLoadRepositories(project, state);
      expect(state.repositories?.map((repo) => repo.path)).toEqual([REPO_A, REPO_B]);
    } finally {
      pageHas.gitGraph = true;
    }
    vi.spyOn(pageDeps, 'gitGraphLoadRepositories').mockResolvedValue(undefined);
    await prLoadRepositories(project, state);
    expect(state.repositories).toEqual([]);
  });
});

describe('the diffs GitHub gave no patch for', () => {
  test('three are read at once, the others wait their turn; a failure is an answer with its error', async () => {
    const releases: ((value: unknown) => void)[] = [];
    const read = (): Promise<unknown> =>
      new Promise((resolve) => {
        releases.push(resolve);
      });
    const results = [1, 2, 3, 4].map(() => prReadTextDiff(unchecked(read)));
    await settle(1);
    expect(releases).toHaveLength(3);
    expect(prTextDiffQueue).toMatchObject({ running: 3 });
    expect(prTextDiffQueue.waiting).toHaveLength(1);
    releases.at(0)?.({ ok: true, patch: '@@' });
    await settle(1);
    expect(releases).toHaveLength(4);
    releases.slice(1).forEach((release, i) => release({ ok: true, patch: `p${i}` }));
    expect((await Promise.all(results)).map((result) => result.patch)).toEqual(['@@', 'p0', 'p1', 'p2']);
    await settle(1);
    expect(prTextDiffQueue).toMatchObject({ running: 0, waiting: [] });
    expect(
      await prReadTextDiff(() => {
        throw new Error('read failed');
      }),
    ).toEqual({ error: 'read failed' });
    expect(await prReadTextDiff(() => Promise.reject(new Error(''))).then((result) => result.error)).toBe('Error');
  });
});
