// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's settings (settings.ts), the cases settings.golden.test.tsx leaves out: a dialog the page lacks, folders
// with no name, a trust decision that comes after the tab left, preferences that cannot be read, the drawer of a state with
// nothing in it, and the context a remote's dialog is given.
// Run: npx vitest run src/renderer/views/git-graph/settings/settings.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pageDeps } from '../page-deps';
import * as settings from './settings';
import type { SettingsState } from './settings';
import { gitGraphState } from '../state';
import { invoke } from '../../../../../testing/git-graph/kit';
import { fieldsIn } from '../../../../common/unknown-values';
import { wireGitGraph } from '../../../app/wire/git-graph';
import { wireProjectPage } from '../../../app/wire/project-page';
import { wireShell } from '../../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const flush = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
const original = { ...pageDeps };
const api = vi.fn<(name: string, ...args: unknown[]) => Promise<unknown>>();
const load = vi.fn(() => Promise.resolve());
const paint = vi.fn();
let active = true;

beforeEach(() => {
  api.mockReset();
  api.mockResolvedValue({ ok: true });
  load.mockClear();
  paint.mockClear();
  active = true;
  Object.assign(pageDeps, {
    gitGraphApi: api,
    gitGraphLoadGraph: load,
    gitGraphPaint: paint,
    gitGraphStillActive: () => active,
    pathBasename: (path: string) => path.split('/').filter(Boolean).pop() ?? '',
    gitGraphIsMulti: () => false,
    gitGraphIcon: () => '<i></i>',
  });
});
afterEach(() => {
  Object.assign(pageDeps, original);
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const project = { id: 'p1' };
const repo = { path: '/work/shop' };
const body = (): HTMLElement => document.body.appendChild(document.createElement('div'));

test('a dialog the page does not have is declined, with a line in the console, never a popup', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(await settings.gitGraphOptionalDialog('gitGraphShowNothingDialog', {})).toBeNull();
  expect(error).toHaveBeenCalledWith('Git Graph: gitGraphShowNothingDialog is not available yet.');
});

test('repositories with no folder name are ordered by their path, and the project folder stays first', () => {
  const repos = [{ path: '/b' }, { path: '/' }, { path: '/a/zeta' }, { path: '/c', project: true }];
  expect(settings.gitGraphSortRepositories(repos, 'name').map((r) => r.path)).toEqual(['/c', '/', '/b', '/a/zeta']);
  expect(settings.gitGraphSortRepositories(repos, 'fullPath').map((r) => r.path)).toEqual(['/c', '/', '/a/zeta', '/b']);
  expect(settings.gitGraphSortRepositories(repos, 'attachmentOrder').map((r) => r.path)).toEqual(['/c', '/b', '/', '/a/zeta']);
  expect(settings.gitGraphSortRepositories(null)).toEqual([]);
});

test("the trust of a repository's own config is asked once, and a decision that comes after the tab left is not acted on", async () => {
  api.mockImplementation((name) => Promise.resolve(name === 'readProjectFile' ? { ok: true, content: '{"issueLinking":{}}' } : { ok: true }));
  pageDeps.gitGraphShowTrustRepoConfigDialog = vi.fn(() => Promise.resolve(true));
  const state: SettingsState = { selectedRepo: repo.path, repoConfig: {} };
  const host = body();
  await settings.gitGraphMaybePromptTrust(project, state, host, repo);
  expect(api).toHaveBeenCalledWith('trustGitGraphRepoConfig', 'p1', repo.path, true);
  expect(load).toHaveBeenCalledTimes(1);
  // The same repository is not asked again.
  api.mockClear();
  await settings.gitGraphMaybePromptTrust(project, state, host, repo);
  expect(api).not.toHaveBeenCalled();
  // The tab left while the dialog was open: the decision is kept, the graph is not read again.
  const left: SettingsState = { selectedRepo: repo.path, repoConfig: {} };
  pageDeps.gitGraphShowTrustRepoConfigDialog = vi.fn(() => {
    active = false;
    return Promise.resolve(false);
  });
  load.mockClear();
  await settings.gitGraphMaybePromptTrust(project, left, host, repo);
  expect(api).toHaveBeenCalledWith('trustGitGraphRepoConfig', 'p1', repo.path, false);
  expect(load).not.toHaveBeenCalled();
});

test('the initial preferences that cannot be read are left out, the others are applied', async () => {
  const state: SettingsState = {};
  await settings.gitGraphLoadInitialPreferences(project, state, null);
  expect(api).not.toHaveBeenCalled();
  api.mockImplementation((name) => (name === 'getGitGraphRepoConfig' ? Promise.reject(new Error('no config')) : Promise.resolve({ ok: true, preferences: { graphStyle: 'angular' } })));
  await settings.gitGraphLoadInitialPreferences(project, state, repo);
  expect(state.repoConfig).toBeUndefined();
  expect(state.globalPrefs).toMatchObject({ graphStyle: 'angular' });
  api.mockImplementation((name) => (name === 'getGitGraphRepoConfig' ? Promise.resolve({ ok: true, config: { showTags: true, onLoadShowSpecificBranches: ['dev'] } }) : Promise.reject(new Error('no prefs'))));
  const second: SettingsState = {};
  await settings.gitGraphLoadInitialPreferences(project, second, repo);
  expect(second.repoConfig).toMatchObject({ showTags: true });
  expect(second.branchSelection).toEqual(['dev']);
});

test("the drawer of a state with nothing in it is titled and tabbed as the repository's, and a folder with no name is its path", () => {
  expect(settings.gitGraphSettingsHeaderProps({})).toEqual({ title: 'Repository Settings', tab: 'repository' });
  pageDeps.gitGraphIsMulti = () => true;
  expect(settings.gitGraphSettingsHeaderProps({ repositories: [{ path: '/' }], selectedRepo: '/' })).toEqual({ title: 'Repository Settings: /', tab: 'repository' });
  expect(settings.gitGraphSettingsHeaderProps({ repositories: [{ path: '/work/shop' }], selectedRepo: '/work/shop', settingsTab: 'global' })).toEqual({ title: 'Repository Settings: shop', tab: 'global' });
  const props = settings.gitGraphRepositorySettingsProps({}, { path: '/' });
  expect(props).toMatchObject({ config: {}, remotes: [], placeholder: '/' });
  expect(props.icon('x', 12)).toBe('<i></i>');
});

test("drawing the drawer of a state with no tab chosen shows the repository's settings; with no drawer in the body it does nothing", () => {
  const host = body();
  const state = Object.assign(gitGraphState('no-tab'), { selectedRepo: '/work/shop', repositories: [repo], settingsTab: '' });
  settings.gitGraphRenderSettingsDrawer(project, state, host);
  expect(host.querySelector('#gg-settings-drawer')).toBeNull();
  host.innerHTML = '<div id="gg-settings-drawer"></div>';
  settings.gitGraphRenderSettingsDrawer(project, state, host);
  expect(host.querySelector('#gg-settings-drawer')?.textContent).toContain('Repository Settings');
});

test("a remote's dialog is given the repository, the remotes, and a way to read the graph again", async () => {
  const asked: unknown[][] = [];
  pageDeps.gitGraphShowAddRemoteDialog = vi.fn((...args: unknown[]) => {
    asked.push(args);
    return Promise.resolve(null);
  });
  pageDeps.gitGraphShowEditRemoteDialog = vi.fn((...args: unknown[]) => {
    asked.push(args);
    return Promise.resolve(null);
  });
  const host = body();
  const bare = Object.assign(gitGraphState('bare'), { remotes: undefined });
  const actions = settings.gitGraphRepositoryActions(project, bare, host, repo);
  actions.addRemote();
  actions.editRemote('origin');
  await flush();
  const ctx = fieldsIn(asked[0]?.[0]);
  expect(ctx).toMatchObject({ projectId: 'p1', folderPath: '/work/shop', remotes: [], defaultBranch: 'main', customProviders: [], sampleSubjects: [] });
  void invoke(ctx, 'refresh');
  expect(load).toHaveBeenCalledWith(project, bare, host, { reset: true });
  expect(asked[1]?.[1]).toBeUndefined();
  const full = Object.assign(gitGraphState('full'), {
    remotes: [{ name: 'origin', url: 'u' }],
    headBranchName: 'trunk',
    globalPrefs: { customPullRequestProviders: [{ name: 'Corp' }] },
    rawCommits: Array.from({ length: 50 }, (_, i) => ({ subject: `c${i}` })),
  });
  settings.gitGraphRepositoryActions(project, full, host, repo).editRemote('origin');
  await flush();
  expect(asked[2]?.[0]).toMatchObject({ defaultBranch: 'trunk', customProviders: [{ name: 'Corp' }], remotes: [{ name: 'origin', url: 'u' }] });
  expect(fieldsIn(asked[2]?.[0]).sampleSubjects).toHaveLength(40);
  expect(asked[2]?.[1]).toEqual({ name: 'origin', url: 'u' });
});
