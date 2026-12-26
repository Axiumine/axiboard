// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab: the toolbar, settings, Find and the watcher of a History of several repositories.
const srcPaths = require('../testing/paths');
const {
  dropGitGraphModules, fakeElement, GG_API, GG_WEB, GG_DOCS, ggNoRefs, ggCommit, ggMulti, ggFill, flush, bodyWithMenu, anchorStub,
} = require('../testing/git-graph/view-rig');
const { realBody } = require('../testing/git-graph/dom');
// side-effect-free-at-require-time files, so they are `require()`d directly
// (no jsdom/Electron) with the handful of browser globals they read
// (`escapeHtml`, `escapeAttr`, `PICONS`, `window.api`, `showContextMenu`, …)
// provided as plain stubs.
//
// Deliberately does NOT load git-graph-layout.js / git-graph-menus.js /
// git-graph-dialogs.js (files owned elsewhere): every call into them is
// behind a `typeof x === 'function'` guard, and this suite exists partly to
// prove that guard holds — the tab's own logic must not depend on those
// files being present. git-graph-settings.js is different: it's this same
// tab's own secondary-UI code, just split into its own file for size, so it
// loads here unguarded exactly like git-graph-render.js does.
const { test } = require('node:test');
const assert = require('node:assert/strict');

// The tab is the TypeScript modules of src/renderer/views/git-graph (R12a):
// index.ts gathers what project-git-graph-view.js exported.
const GG_VIEW = srcPaths.file('src/renderer/views/git-graph/index.ts');
const render = require(srcPaths.file('src/renderer/views/git-graph/render.ts'));

const settings = require(srcPaths.file('src/renderer/views/git-graph/settings/settings.ts'));

const view = require(GG_VIEW);
const {
  gitGraphControlBarHtml, gitGraphSettingsHeaderHtml,
} = require('../testing/git-graph/markup.tsx');

test('the toolbar has no Show Remote; the checked-out branch is where it was, one chip with one repository', () => {
  const project = { id: 'proj-head-1', folders: [{ path: GG_API }] };
  const state = view.gitGraphState('proj-head-1');
  state.repositories = [{ path: GG_API, git: true }];
  state.selectedRepo = GG_API;
  state.headBranchName = 'feature/login';
  const html = gitGraphControlBarHtml(project, state);
  assert.doesNotMatch(html, /id="gg-show-remote"|Show Remote/);
  assert.match(html, /<div class="gg-head-branches" id="gg-head-branches"><span class="gg-head-branch" title="Checked out: feature\/login">.*<span>feature\/login<\/span><\/span><\/div>/);
  assert.ok(html.indexOf('gg-branches-btn') < html.indexOf('gg-head-branches') && html.indexOf('gg-head-branches') < html.indexOf('gg-toolbar-right'), 'right after the Branches button');

  // Not known from the graph yet: the repository's own snapshot; detached: where.
  state.headBranchName = null;
  state.repositories = [{ path: GG_API, git: true, branch: 'main' }];
  assert.match(gitGraphControlBarHtml(project, state), /<span>main<\/span>/);
  state.repositories = [{ path: GG_API, git: true, branch: '', detached: true }];
  state.headHash = 'abcdef1234567890';
  state.rawCommits = [{ hash: 'abcdef1234567890', shortHash: 'abcdef12' }];
  assert.match(gitGraphControlBarHtml(project, state), /<span>detached at abcdef12<\/span>/);
  state.headHash = null;
  state.repositories = [{ path: GG_API, git: true }];
  assert.doesNotMatch(gitGraphControlBarHtml(project, state), /gg-head-branch/, 'nothing known: no chip');
});

test('with several repositories the toolbar shows each one\'s checked-out branch in its color, with its name as the tooltip', () => {
  const { state, project } = ggMulti('proj-head-multi', [GG_API, GG_WEB, GG_DOCS]);
  ggFill(state, {
    [GG_API]: { headBranchName: 'main', rawCommits: [ggCommit('a1', '2024-03-01T00:00:00Z')] },
    [GG_WEB]: { headBranchName: 'release/2', rawCommits: [ggCommit('b1', '2024-03-02T00:00:00Z')] },
    [GG_DOCS]: { headBranchName: null, headHash: 'dddddddd1', rawCommits: [ggCommit('dddddddd1', '2024-03-03T00:00:00Z')] },
  });
  const html = gitGraphControlBarHtml(project, state);
  const chips = [...html.matchAll(/<span class="gg-head-branch" title="([^"]*)" style="--repo-color:(#[0-9a-f]{6})">/g)].map(m => [m[1], m[2]]);
  const colors = global.gitRepoColors(project, state.repositories);
  assert.deepEqual(chips, [['api: main', colors[GG_API]], ['web: release/2', colors[GG_WEB]], ['docs: detached at ddddddd', colors[GG_DOCS]]]);
  assert.doesNotMatch(html, /id="gg-show-remote"/);
  assert.match(html, /Branches: Show All/);
});

test('Show Remote is in the Branches dropdown, in the row of the tabs, right before the A to Z button', () => {
  const { state, project } = ggMulti('proj-remote-menu', [GG_API]);
  state.selectedRepos = [GG_API];
  state.refs = { heads: [{ name: 'main' }], remotes: [{ remote: 'origin', name: 'main' }], tags: [] };
  state.showRemoteBranches = true;
  // A real menu element (D2b: the dropdown is a live React root, drawn into an element).
  const menu = realBody();
  global.document = { addEventListener() {}, removeEventListener() {} };
  global.window = { innerHeight: 900 };
  view.gitGraphOpenBranchesMenu(project, state, bodyWithMenu(menu), anchorStub());
  const html = menu.innerHTML;
  const tabs = html.indexOf('class="gg-branches-tabs"');
  const remote = html.indexOf('id="gg-show-remote"');
  const sort = html.indexOf('id="gg-branches-sort"');
  const search = html.indexOf('class="gg-branches-search"');
  assert.ok(tabs >= 0 && tabs < remote && remote < sort && sort < search, 'Branches/Tags tabs, Show Remote, A to Z, then the filter');
  assert.match(html, /<input id="gg-show-remote" type="checkbox" checked=""> Show Remote/);
  assert.match(html, /data-name="origin\/main"/, 'remote branches are listed while it is on');
  assert.doesNotMatch(html, /gg-branches-section/, 'one repository: no sections');
});

test('Show Remote applies to every repository shown: all their configs, then all are read again', async () => {
  const { state, project } = ggMulti('proj-remote-all');
  ggFill(state, {
    [GG_API]: { rawCommits: [ggCommit('a1', '2024-03-01T00:00:00Z')], refs: { heads: [{ name: 'main' }], remotes: [], tags: [] } },
    [GG_WEB]: { rawCommits: [ggCommit('b1', '2024-03-01T00:00:00Z')], refs: { heads: [{ name: 'main' }], remotes: [], tags: [] } },
  });
  state.showRemoteBranches = true;
  const patched = [];
  const asked = [];
  global.document = { addEventListener() {}, removeEventListener() {} };
  global.localStorage = { setItem() {}, getItem() { return null; } };
  global.window = {
    innerHeight: 900,
    api: {
      setGitGraphRepoConfig: (_id, folder, patch) => { patched.push([folder, patch]); return Promise.resolve({ ok: true, config: { ...patch } }); },
      getProjectGitGraph: (_id, folder, opts) => { asked.push([folder, opts.showRemote]); return Promise.resolve({ ok: true, commits: [], refs: ggNoRefs(), hasMore: false }); },
    },
  };
  // D2b-2: the dropdown's controls are React handlers: a real element, and Show Remote clicked off.
  const menu = realBody();
  const body = bodyWithMenu(menu);
  view.gitGraphOpenBranchesMenu(project, state, body, anchorStub());
  const box = menu.querySelector('#gg-show-remote');
  box.dispatchEvent(new box.ownerDocument.defaultView.MouseEvent('click', { bubbles: true, cancelable: true }));
  await flush();
  assert.equal(state.showRemoteBranches, false);
  assert.deepEqual(patched.map(p => p[0]).sort(), [GG_API, GG_WEB]);
  assert.ok(patched.every(p => p[1].showRemoteBranches === false));
  assert.deepEqual(asked.map(a => a[0]).sort(), [GG_API, GG_WEB]);
  assert.ok(asked.every(a => a[1] === false), 'both are asked without remote branches');
});

test('the Branches button says Show All, or how many branches in how many repositories', () => {
  const { state } = ggMulti('proj-branches-label');
  ggFill(state, {
    [GG_API]: { refs: { heads: [{ name: 'main' }, { name: 'dev' }], remotes: [], tags: [] }, branchSelection: 'all' },
    [GG_WEB]: { refs: { heads: [{ name: 'main' }], remotes: [], tags: [] }, branchSelection: 'all' },
  });
  assert.equal(view.gitGraphBranchesLabel(state), 'Show All');
  state.slices.get(GG_WEB).branchSelection = ['main'];
  assert.equal(view.gitGraphBranchesLabel(state), '3 branches · 2 repos');
  state.slices.get(GG_API).branchSelection = ['main'];
  assert.equal(view.gitGraphBranchesLabel(state), '2 branches · 2 repos');
  state.selectedRepos = [GG_API];
  state.branchSelection = ['main', 'dev'];
  assert.equal(view.gitGraphBranchesLabel(state), '2 branches', 'one repository: as it always was');
});

test('the watcher reloads only the slice of the repository that changed, and ignores one that is not shown', async () => {
  const modulePath = GG_VIEW;
  dropGitGraphModules();
  let watcherCallback = null;
  const asked = [];
  const body = fakeElement();
  const project = { id: 'proj-watch-multi' };
  global.document = { addEventListener() {}, removeEventListener() {}, getElementById: (id) => (id === 'git-workspace-view' ? body : null) };
  global.window = {
    api: {
      onGitGraphRepoChanged: (cb) => { watcherCallback = cb; },
      getProjectGitGraph: (_id, folder, opts) => { asked.push([folder, opts.skip, opts.limit]); return Promise.resolve({ ok: true, commits: [ggCommit('w-new', '2024-03-01T00:00:00Z')], refs: ggNoRefs(), hasMore: false }); },
    },
  };
  global.selectedProject = () => project;
  global.projectTab = () => 'git'; global.projectGitView = () => 'history';
  const freshView = require(modulePath);
  try {
    const state = freshView.gitGraphState(project.id);
    state.repositories = [GG_API, GG_WEB, GG_DOCS].map(p => ({ path: p, git: true }));
    state.selectedRepo = GG_API;
    state.selectedRepos = [GG_API, GG_WEB];
    freshView.gitGraphSyncSlices(state, freshView.gitGraphShownRepos(state));
    for (const slice of state.slices.values()) { slice.rawCommits = [ggCommit(`${slice.tag}-1`, '2024-03-01T00:00:00Z')]; slice.configLoaded = true; }
    freshView.gitGraphRecomputeLayout(state);
    freshView.gitGraphEnsureWatcherBound();

    watcherCallback(GG_WEB, { workingTree: true });
    await flush();
    assert.deepEqual(asked, [[GG_WEB, 0, 150]], 'one slice, quietly, as many commits as it holds (at least its share of a page)');
    assert.deepEqual(state.rows.map(r => r.hash).sort(), ['r0:r0-1', 'r1:w-new'], 'the answer replaced that repository\'s commits only');

    asked.length = 0;
    watcherCallback(GG_DOCS, {});
    await flush();
    assert.deepEqual(asked, [], 'a repository that is not shown changes nothing');
  } finally {
    delete require.cache[modulePath];
  }
});

test('ticking a tab\'s checkbox shows another repository, clears the record and the ticks, and remembers the selection', async () => {
  const project = { id: 'proj-toggle', folders: [GG_API, GG_WEB, GG_DOCS].map(p => ({ path: p })) };
  const state = view.gitGraphState(project.id);
  state.repositories = [GG_API, GG_WEB, GG_DOCS].map(p => ({ path: p, git: true }));
  state.selectedRepo = GG_API;
  state.selectedRepos = [GG_API];
  state.rows = [ggCommit('a1', '2024-03-01T00:00:00Z')];
  state.selectedHash = 'a1';
  state.detailsData = { mode: 'single', hash: 'a1', kind: 'commit' };
  state.checkedHashes = new Set(['a1']);
  const saved = {};
  global.localStorage = { setItem: (k, v) => { saved[k] = v; }, getItem: (k) => saved[k] || null };
  const asked = [];
  global.window = { api: { getProjectGitGraph: (_id, folder) => { asked.push(folder); return Promise.resolve({ ok: true, commits: [ggCommit(`${folder.slice(-3)}1`, '2024-03-01T00:00:00Z')], refs: ggNoRefs(), hasMore: false }); } } };
  const body = fakeElement();
  const repos = state.repositories;

  assert.equal(view.gitGraphChangeSelection(project, state, body, () => global.gitRepoToggle(state, repos, repos[2])), true);
  assert.deepEqual(state.selectedRepos, [GG_API, GG_DOCS]);
  assert.equal(state.detailsData, null);
  assert.equal(state.selectedHash, null);
  assert.equal(state.checkedHashes.size, 0);
  assert.equal(JSON.parse(saved['gitGraph.ui.proj-toggle']).selectedRepos.join(), `${GG_API},${GG_DOCS}`);
  assert.equal(JSON.parse(saved['gitGraph.ui.proj-toggle']).selectedRepo, GG_API);
  await flush();
  assert.deepEqual(asked.sort(), [GG_API, GG_DOCS]);
  assert.deepEqual(state.rows.map(r => r.hash).sort(), ['r0:api1', 'r2:ocs1'].sort());

  // Taking away the last one shown changes nothing.
  assert.equal(view.gitGraphChangeSelection(project, state, body, () => global.gitRepoToggle(state, repos, repos[0])), true, 'api goes, docs stays');
  assert.equal(state.selectedRepo, GG_DOCS, 'the first one left becomes the primary');
  assert.deepEqual(state.selectedRepos, [GG_DOCS]);
  assert.equal(view.gitGraphChangeSelection(project, state, body, () => global.gitRepoToggle(state, repos, repos[2])), false);
  await flush();

  // A name click shows that repository alone, and the table is a plain one again: plain hashes, no slices.
  asked.length = 0;
  assert.equal(view.gitGraphChangeSelection(project, state, body, () => global.gitRepoSelectOnly(state, repos, repos[1])), true);
  await flush();
  assert.deepEqual(state.selectedRepos, [GG_WEB]);
  assert.deepEqual(asked, [GG_WEB]);
  assert.equal(state.slices.size, 0);
  assert.deepEqual(state.rows.map(r => r.hash), ['web1']);
});

test('the primary\'s settings follow it from slice to state when another repository becomes the primary', async () => {
  const { state, project } = ggMulti('proj-primary-swap');
  global.localStorage = { setItem() {}, getItem() { return null; } };
  global.window = { api: { getProjectGitGraph: () => Promise.resolve({ ok: true, commits: [], refs: ggNoRefs(), hasMore: false }) } };
  ggFill(state, {
    [GG_API]: { branchSelection: ['main'], showStashesPref: true, repoConfig: { customDisplayName: 'api' }, remotes: [{ name: 'origin' }] },
    [GG_WEB]: { branchSelection: ['ui'], showStashesPref: false, repoConfig: { customDisplayName: 'web' }, remotes: [{ name: 'upstream' }], headBranchName: 'ui' },
  });
  state.branchSelection = ['main-edited-in-the-primary'];
  const repos = state.repositories;
  view.gitGraphChangeSelection(project, state, fakeElement(), () => global.gitRepoToggle(state, repos, repos[0]));
  assert.equal(state.selectedRepo, GG_WEB);
  assert.deepEqual(state.branchSelection, ['ui'], 'the new primary\'s selection');
  assert.equal(state.showStashesPref, false);
  assert.equal(state.repoConfig.customDisplayName, 'web');
  assert.deepEqual(state.remotes, [{ name: 'upstream' }]);
  assert.equal(state.headBranchName, 'ui');
  await flush();
  assert.equal(state.slices.has(GG_API), false, 'the repository that left has no slice');
});

test('a patch to another repository\'s config lands on its slice; the primary\'s goes through the state', async () => {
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
  assert.deepEqual(state.branchSelection, 'all', 'the state is the primary\'s, untouched');
  await settings.gitGraphPatchRepoConfigFor(project, state, GG_API, { showTags: true });
  assert.deepEqual(state.branchSelection, ['x'], 'the primary\'s patch applies to the state');
  assert.deepEqual(state.slices.get(GG_API).branchSelection, ['x'], 'and to its slice');
  assert.deepEqual(calls, [GG_WEB, GG_API]);
});

test('the settings drawer says which repository its settings are, once several are shown', () => {
  const { state } = ggMulti('proj-settings-title');
  assert.match(gitGraphSettingsHeaderHtml(state), /<div class="gg-settings-header">Repository Settings: api<button/);
  state.selectedRepos = [GG_API];
  assert.match(gitGraphSettingsHeaderHtml(state), /<div class="gg-settings-header">Repository Settings<button/);
});

test('Find also matches the repository\'s name and the plain hash', () => {
  const rows = render.gitGraphNamespaceRows([ggCommit('abc1234', '2024-03-01T00:00:00Z')], 'r1', GG_WEB);
  rows[0].subject = 'unrelated';
  assert.deepEqual(view.gitGraphFindMatches(rows, 'web', false), [0], 'the repository\'s name');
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
  global.window = { api: { getProjectGitGraph: (_id, folder, opts) => { calls.push([folder, opts.limit, opts.refsUnchanged]); return Promise.resolve({ ok: true, commits: [ggCommit('b1', '2024-03-01T00:00:00Z')], refs: ggNoRefs(), hasMore: false }); } } };
  await view.gitGraphLoadGraph(project, state, fakeElement(), { reset: true });
  assert.deepEqual(calls, [[GG_WEB, 300, false]], 'the initial load, in full, for the one repository');
  assert.deepEqual(state.rows.map(r => r.hash), ['b1']);
  assert.equal(state.slices.size, 0);
  assert.equal(view.gitGraphIsMulti(state), false);
  assert.equal(state.loadedKey, GG_WEB);
});

test('a History loaded for other repositories is loaded again when a view hands over another selection', async () => {
  const project = { id: 'proj-carried', root: GG_API, folders: [GG_API, GG_WEB].map(p => ({ path: p })) };
  const state = view.gitGraphState(project.id);
  state.repositories = [GG_API, GG_WEB].map(p => ({ path: p, git: true }));
  state.selectedRepo = GG_API;
  state.selectedRepos = [GG_API];
  state.loadedKey = GG_API;
  state.rows = [ggCommit('a1', '2024-03-01T00:00:00Z')];
  const asked = [];
  global.document = { addEventListener() {}, removeEventListener() {}, getElementById: () => null };
  global.selectedProject = () => project;
  global.projectTab = () => 'git'; global.projectGitView = () => 'history';
  global.localStorage = { setItem() {}, getItem() { return null; } };
  global.window = { api: { getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: state.repositories }), getProjectGitGraph: (_id, folder) => { asked.push(folder); return Promise.resolve({ ok: true, commits: [], refs: ggNoRefs(), hasMore: false }); } } };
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
    const keys = new Set(state.rows.map(r => r.hash));
    const laneOf = (key) => state.layout[state.rows.findIndex(r => r.hash === key)].lane;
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
  const project = { id: 'proj-restore', root: GG_API, folders: [GG_API, GG_WEB, GG_DOCS].map(p => ({ path: p })) };
  const stored = { 'gitGraph.ui.proj-restore': JSON.stringify({ selectedRepo: GG_WEB, selectedRepos: [GG_API, GG_WEB] }) };
  global.localStorage = { setItem: (k, v) => { stored[k] = v; }, getItem: (k) => stored[k] || null };
  global.document = { addEventListener() {}, removeEventListener() {}, getElementById: () => null };
  global.selectedProject = () => project;
  global.projectTab = () => 'git'; global.projectGitView = () => 'history';
  const asked = [];
  global.window = {
    api: {
      getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: [GG_API, GG_WEB, GG_DOCS].map(p => ({ path: p, git: true })) }),
      getProjectGitGraph: (_id, folder) => { asked.push(folder); return Promise.resolve({ ok: true, commits: [ggCommit(`${folder.slice(-3)}1`, '2024-03-01T00:00:00Z')], refs: ggNoRefs(), hasMore: false }); },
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

test('the primary repository\'s staged count follows it, and a change off screen marks the History to be read again', () => {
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
