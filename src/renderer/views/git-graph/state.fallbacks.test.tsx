// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's state (state.ts) before it knows its repositories or slices: a state that has none of them yet names, tags and
// finds nothing, makes its slices when it first needs them, and a slice without remotes has none.
import { expect, test } from 'vitest';
import type { GgState } from './types';
import { gitGraphDetailsRepo, gitGraphLoadUiPrefs, gitGraphMirrorPrimary, gitGraphNoRowsText, gitGraphRepoByTag, gitGraphRepoName, gitGraphRepoTag, gitGraphSyncSlices, gitGraphUiKey } from './state';
import { stateWith } from '../../../../testing/git-graph/state-with';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

wireGitGraph();

const state = (over: object = {}): GgState => stateWith(over);

test("a repository is called by its label, else its folder's name, else its path; a state with none knows none", () => {
  const known = state({ repositories: [{ path: '/work/shop', label: 'project' }, { path: '/work/api' }] });
  expect(gitGraphRepoName(known, '/work/shop')).toBe('project');
  expect(gitGraphRepoName(known, '/work/api')).toBe('api');
  expect(gitGraphRepoName(state(), '/work/other')).toBe('other');
  expect(gitGraphRepoName(state(), '')).toBe('');
});

test("a tag is the position among the tabs, and names the repository back; a tag that is no one's is no repository", () => {
  const known = state({ repositories: [{ path: '/a' }, { path: '/b' }] });
  expect(gitGraphRepoTag(known, '/b')).toBe('r1');
  expect(gitGraphRepoTag(known, '/c')).toBeNull();
  expect(gitGraphRepoTag(state(), '/a')).toBeNull();
  expect(gitGraphRepoByTag(known, 'r1')).toEqual({ path: '/b' });
  expect(gitGraphRepoByTag(known, 'r7')).toBeNull();
  expect(gitGraphRepoByTag(known, 'nope')).toBeNull();
  expect(gitGraphRepoByTag(known, undefined)).toBeNull();
  expect(gitGraphRepoByTag(state(), 'r0')).toBeNull();
});

test('the repository of the open record is the one named, or the primary when the state lists none', () => {
  const known = state({ repositories: [{ path: '/a' }, { path: '/b' }], selectedRepo: '/a', detailsData: { repoPath: '/b' } });
  expect(gitGraphDetailsRepo(known)).toEqual({ path: '/b' });
  expect(gitGraphDetailsRepo(state({ selectedRepo: '/a', detailsData: { repoPath: '/b' } }))).toBeNull();
  expect(gitGraphDetailsRepo(state({ repositories: [{ path: '/a' }], selectedRepo: '/a' }))).toEqual({ path: '/a' });
});

test('a saved view that holds no object says nothing', () => {
  for (const text of ['null', '3', '"main"']) {
    localStorage.setItem(gitGraphUiKey('odd'), text);
    expect(gitGraphLoadUiPrefs('odd')).toEqual({});
  }
  localStorage.removeItem(gitGraphUiKey('odd'));
});

test('a state with no slices yet makes them for the repositories shown', () => {
  const first = state({ repositories: [{ path: '/a' }], selectedRepo: '/a', slices: undefined });
  gitGraphSyncSlices(first, [{ path: '/a' }]);
  expect([...(first.slices as Map<string, unknown>).keys()]).toEqual(['/a']);
  expect((first.slices as Map<string, { tag: string | null }>).get('/a')?.tag).toBe('r0');
});

test("the primary's slice with no remotes gives the state none", () => {
  const slice = { stashes: [], uncommitted: null, headHash: 'h', headBranchName: 'main', rawCommits: [] };
  const mirrored = state({ selectedRepo: '/a', slices: new Map([['/a', slice]]), remotes: ['old'] });
  gitGraphMirrorPrimary(mirrored);
  expect(mirrored.remotes).toEqual([]);
  expect(mirrored.stagedCount).toBe(0);
  expect(mirrored.headBranchName).toBe('main');
});

test('an empty table blames the selection only when the repository has a branch', () => {
  const known = (refs: unknown) => state({ repositories: [{ path: '/a' }], selectedRepo: '/a', refs });
  expect(gitGraphNoRowsText(known(null))).toBe('No commits yet.');
  expect(gitGraphNoRowsText(known({}))).toBe('No commits yet.');
  expect(gitGraphNoRowsText(known({ heads: [] }))).toBe('No commits yet.');
  expect(gitGraphNoRowsText(known({ heads: [{ name: 'main' }] }))).toBe('No commits in the selected branches and tags.');
});
