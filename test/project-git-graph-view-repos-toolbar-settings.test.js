// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of project-git-graph-view-repos-toolbar.test.js.

const srcPaths = require('../testing/paths');
const { fakeElement, GG_API, GG_WEB, GG_DOCS, ggNoRefs, ggCommit, ggMulti, ggFill, flush } = require('./helpers/git-graph-view-rig');
Object.assign(global, require('../testing/git-graph/markup.tsx'));
const { realBody, realDocument } = require('../testing/git-graph/dom');
const { test } = require('node:test');
const assert = require('node:assert/strict');

// The tab is the TypeScript modules of src/renderer/views/git-graph (R12a):
// index.ts gathers what project-git-graph-view.js exported.
const GG_VIEW = srcPaths.file('src/renderer/views/git-graph/index.ts');
const render = require(srcPaths.file('src/renderer/views/git-graph/render.ts'));

const settings = require(srcPaths.file('src/renderer/views/git-graph/settings/settings.ts'));

const view = require(GG_VIEW);

// What these tests ran with when they shared one file: no project on screen, so no load paints by itself.
global.selectedProject = () => null;
// And a page, whose theme the toolbar reads.
global.window = { api: {} };
const { gitGraphControlBarHtml, gitGraphSettingsHeaderHtml } = require('../testing/git-graph/markup.tsx');

test("the primary's settings follow it from slice to state when another repository becomes the primary", async () => {
  const { state, project } = ggMulti('proj-primary-swap');
  global.localStorage = {
    setItem() {},
    getItem() {
      return null;
    },
  };
  global.window = { api: { getProjectGitGraph: () => Promise.resolve({ ok: true, commits: [], refs: ggNoRefs(), hasMore: false }) } };
  ggFill(state, {
    [GG_API]: { branchSelection: ['main'], showStashesPref: true, repoConfig: { customDisplayName: 'api' }, remotes: [{ name: 'origin' }] },
    [GG_WEB]: { branchSelection: ['ui'], showStashesPref: false, repoConfig: { customDisplayName: 'web' }, remotes: [{ name: 'upstream' }], headBranchName: 'ui' },
  });
  state.branchSelection = ['main-edited-in-the-primary'];
  const repos = state.repositories;
  view.gitGraphChangeSelection(project, state, fakeElement(), () => global.gitRepoToggle(state, repos, repos[0]));
  assert.equal(state.selectedRepo, GG_WEB);
  assert.deepEqual(state.branchSelection, ['ui'], "the new primary's selection");
  assert.equal(state.showStashesPref, false);
  assert.equal(state.repoConfig.customDisplayName, 'web');
  assert.deepEqual(state.remotes, [{ name: 'upstream' }]);
  assert.equal(state.headBranchName, 'ui');
  await flush();
  assert.equal(state.slices.has(GG_API), false, 'the repository that left has no slice');
});

test("a patch to another repository's config lands on its slice; the primary's goes through the state", async () => {
  const { state, project } = ggMulti('proj-patch-for');
  ggFill(state, { [GG_API]: {}, [GG_WEB]: {} });
  const calls = [];
  global.window = {
    api: {
      setGitGraphRepoConfig: (_id, folder, patch) => {
        calls.push(folder);
        return Promise.resolve({ ok: true, config: { branchDropdownSelection: ['x'], showStashes: false, ...patch } });
      },
    },
  };
  await settings.gitGraphPatchRepoConfigFor(project, state, GG_WEB, { showTags: false });
  assert.deepEqual(state.slices.get(GG_WEB).branchSelection, ['x']);
  assert.equal(state.slices.get(GG_WEB).showStashesPref, false);
  assert.equal(state.slices.get(GG_WEB).showTags, false);
  assert.deepEqual(state.branchSelection, 'all', "the state is the primary's, untouched");
  await settings.gitGraphPatchRepoConfigFor(project, state, GG_API, { showTags: true });
  assert.deepEqual(state.branchSelection, ['x'], "the primary's patch applies to the state");
  assert.deepEqual(state.slices.get(GG_API).branchSelection, ['x'], 'and to its slice');
  assert.deepEqual(calls, [GG_WEB, GG_API]);
});

test('the settings drawer says which repository its settings are, once several are shown', () => {
  const { state } = ggMulti('proj-settings-title');
  assert.match(gitGraphSettingsHeaderHtml(state), /<div class="gg-settings-header">Repository Settings: api<button/);
  state.selectedRepos = [GG_API];
  assert.match(gitGraphSettingsHeaderHtml(state), /<div class="gg-settings-header">Repository Settings<button/);
});

test("Find also matches the repository's name and the plain hash", () => {
  const rows = render.gitGraphNamespaceRows([ggCommit('abc1234', '2024-03-01T00:00:00Z')], 'r1', GG_WEB);
  rows[0].subject = 'unrelated';
  assert.deepEqual(view.gitGraphFindMatches(rows, 'web', false), [0], "the repository's name");
  assert.deepEqual(view.gitGraphFindMatches(rows, 'abc1234', false), [0], 'the plain hash, not only the key');
  assert.deepEqual(view.gitGraphFindMatches(rows, 'nothing', false), []);
});

test('a commit asked for from elsewhere is found by the key of its own repository', () => {
  const { state, project } = ggMulti('proj-focus-multi');
  ggFill(state, {
    [GG_API]: { rawCommits: [ggCommit('same', '2024-03-02T00:00:00Z')] },
    [GG_WEB]: { rawCommits: [ggCommit('same', '2024-03-01T00:00:00Z')] },
  });
  global.window = { api: { getGitGraphCommitDetail: () => new Promise(() => {}) } };
  state.pendingFocusHash = 'same';
  state.pendingFocusRepo = GG_WEB;
  view.gitGraphFocusPending(project, state, fakeElement());
  assert.equal(state.selectedHash, 'r1:same', 'the commit of the repository asked for, though the hash is in both');
  assert.equal(state.detailsData.repoPath, GG_WEB);
  assert.equal(state.pendingFocusHash, null);
});

test('with one repository shown, none of the several-repository state is used: plain keys, no slices, the old load', async () => {
  const { state, project } = ggMulti('proj-single-as-ever', [GG_WEB]);
  state.slices.set('stale', { path: 'stale' });
  const calls = [];
  global.window = {
    api: {
      getProjectGitGraph: (_id, folder, opts) => {
        calls.push([folder, opts.limit, opts.refsUnchanged]);
        return Promise.resolve({ ok: true, commits: [ggCommit('b1', '2024-03-01T00:00:00Z')], refs: ggNoRefs(), hasMore: false });
      },
    },
  };
  await view.gitGraphLoadGraph(project, state, fakeElement(), { reset: true });
  assert.deepEqual(calls, [[GG_WEB, 300, false]], 'the initial load, in full, for the one repository');
  assert.deepEqual(
    state.rows.map((r) => r.hash),
    ['b1'],
  );
  assert.equal(state.slices.size, 0);
  assert.equal(view.gitGraphIsMulti(state), false);
  assert.equal(state.loadedKey, GG_WEB);
});

test('a History loaded for other repositories is loaded again when a view hands over another selection', async () => {
  const project = { id: 'proj-carried', root: GG_API, folders: [GG_API, GG_WEB].map((p) => ({ path: p })) };
  const state = view.gitGraphState(project.id);
  state.repositories = [GG_API, GG_WEB].map((p) => ({ path: p, git: true }));
  state.selectedRepo = GG_API;
  state.selectedRepos = [GG_API];
  state.loadedKey = GG_API;
  state.rows = [ggCommit('a1', '2024-03-01T00:00:00Z')];
  const asked = [];
  global.document = { addEventListener() {}, removeEventListener() {}, getElementById: () => null };
  global.selectedProject = () => project;
  global.projectTab = () => 'git';
  global.projectGitView = () => 'history';
  global.localStorage = {
    setItem() {},
    getItem() {
      return null;
    },
  };
  global.window = {
    api: {
      getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: state.repositories }),
      getProjectGitGraph: (_id, folder) => {
        asked.push(folder);
        return Promise.resolve({ ok: true, commits: [], refs: ggNoRefs(), hasMore: false });
      },
    },
  };
  const body = fakeElement();
  // Pull Requests or Worktrees handed over both repositories.
  state.selectedRepos = [GG_API, GG_WEB];
  view.renderProjectGitGraphTab(project, body);
  await flush();
  assert.deepEqual(asked.sort(), [GG_API, GG_WEB]);
  assert.equal(state.loadedKey, `${GG_API}\n${GG_WEB}`);
});

test('the lanes of the repositories sit side by side: the layout reads the keys, and every edge points at a row', () => {
  const { computeGitGraphLayout } = require(srcPaths.file('public/git-graph-layout'));
  global.computeGitGraphLayout = computeGitGraphLayout;
  try {
    const { state } = ggMulti('proj-layout-multi');
    ggFill(state, {
      [GG_API]: { rawCommits: [ggCommit('a3', '2024-03-06T00:00:00Z', ['a2']), ggCommit('a2', '2024-03-04T00:00:00Z', ['a1']), ggCommit('a1', '2024-03-02T00:00:00Z')], headHash: 'a3', uncommitted: { changeCount: 1 } },
      [GG_WEB]: { rawCommits: [ggCommit('b2', '2024-03-05T00:00:00Z', ['b1']), ggCommit('b1', '2024-03-03T00:00:00Z')], headHash: 'b2', uncommitted: { changeCount: 2 } },
    });
    assert.equal(state.rows.length, state.layout.length);
    const keys = new Set(state.rows.map((r) => r.hash));
    const laneOf = (key) => state.layout[state.rows.findIndex((r) => r.hash === key)].lane;
    assert.notEqual(laneOf('r0:a3'), laneOf('r1:b2'), 'two repositories never share a lane');
    assert.equal(laneOf('r0:a3'), laneOf('r0:a1'));
    assert.equal(laneOf('r1:b2'), laneOf('r1:b1'));
    for (const entry of state.layout) for (const edge of entry.edges) assert.ok(keys.has(edge.parentHash), `${edge.parentHash} is a row`);
    assert.notEqual(laneOf('r0:#uncommitted'), laneOf('r1:#uncommitted'));
  } finally {
    delete global.computeGitGraphLayout;
  }
});

test('the repositories shown last time come back when the History opens', async () => {
  const project = { id: 'proj-restore', root: GG_API, folders: [GG_API, GG_WEB, GG_DOCS].map((p) => ({ path: p })) };
  const stored = { 'gitGraph.ui.proj-restore': JSON.stringify({ selectedRepo: GG_WEB, selectedRepos: [GG_API, GG_WEB] }) };
  global.localStorage = {
    setItem: (k, v) => {
      stored[k] = v;
    },
    getItem: (k) => stored[k] || null,
  };
  global.document = { addEventListener() {}, removeEventListener() {}, getElementById: () => null, createElement: (tag) => realDocument().createElement(tag) };
  global.selectedProject = () => project;
  global.projectTab = () => 'git';
  global.projectGitView = () => 'history';
  const asked = [];
  global.window = {
    api: {
      getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: [GG_API, GG_WEB, GG_DOCS].map((p) => ({ path: p, git: true })) }),
      getProjectGitGraph: (_id, folder) => {
        asked.push(folder);
        return Promise.resolve({ ok: true, commits: [ggCommit(`${folder.slice(-3)}1`, '2024-03-01T00:00:00Z')], refs: ggNoRefs(), hasMore: false });
      },
    },
  };
  const body = realBody();
  view.renderProjectGitGraphTab(project, body);
  await flush();
  await flush();
  const state = view.gitGraphState(project.id);
  assert.equal(state.selectedRepo, GG_WEB, 'the primary');
  assert.deepEqual(state.selectedRepos, [GG_API, GG_WEB]);
  assert.deepEqual(asked.sort(), [GG_API, GG_WEB]);
  assert.match(body.innerHTML, /gg-multi-repo/);
});

test('Commit Staged Changes sits right before Find, only while files are staged', () => {
  const state = view.gitGraphState('proj-commit-toolbar');
  state.selectedRepo = '/code/app';
  const project = { id: 'proj-commit-toolbar' };
  assert.doesNotMatch(gitGraphControlBarHtml(project, state), /gg-commit-btn/);
  state.stagedCount = 2;
  const html = gitGraphControlBarHtml(project, state);
  assert.match(html, />Commit Staged Changes<\/button>\s*<button[^>]*id="gg-find-btn"/);
  assert.match(html, /title="Commit the 2 staged files of app"/);
});

test("the primary repository's staged count follows it, and a change off screen marks the History to be read again", () => {
  const state = view.gitGraphState('proj-commit-state');
  const slice = view.gitGraphNewSlice('/code/app');
  assert.equal(slice.stagedCount, 0);
  view.gitGraphApplySliceResult(slice, slice.request, { ok: true, commits: [], uncommitted: { changeCount: 3, changes: [], stagedCount: 3 } }, true);
  assert.equal(slice.stagedCount, 3);
  // The Uncommitted Changes row can be switched off: the count still holds.
  slice.showUncommittedChangesPref = false;
  view.gitGraphApplySliceResult(slice, slice.request, { ok: true, commits: [], uncommitted: { changeCount: 1, changes: [], stagedCount: 1 } }, true);
  assert.equal(slice.uncommitted, null);
  assert.equal(slice.stagedCount, 1);
  state.selectedRepo = '/code/app';
  state.slices = new Map([['/code/app', slice]]);
  view.gitGraphMirrorPrimary(state);
  assert.equal(state.stagedCount, 1);

  view.gitGraphMarkStale('proj-commit-state');
  assert.equal(state.stale, false, 'nothing read yet: nothing to read again');
  state.repositories = [{ path: '/code/app' }];
  view.gitGraphRefreshAfterCommit('proj-commit-state');
  assert.equal(state.stale, true);
});
