// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab: the toolbar, settings, Find and the watcher of a History of several repositories.
const srcPaths = require('../testing/paths');
const { dropGitGraphModules, fakeElement, GG_API, GG_WEB, GG_DOCS, ggNoRefs, ggCommit, ggMulti, ggFill, flush, bodyWithMenu, anchorStub } = require('./helpers/git-graph-view-rig');
Object.assign(global, require('../testing/git-graph/markup.tsx'));
const { realBody } = require('../testing/git-graph/dom');
const { test } = require('node:test');
const assert = require('node:assert/strict');

// The tab is the TypeScript modules of src/renderer/views/git-graph (R12a):
// index.ts gathers what project-git-graph-view.js exported.
const GG_VIEW = srcPaths.file('src/renderer/views/git-graph/index.ts');

const view = require(GG_VIEW);

// What these tests ran with when they shared one file: no project on screen, so no load paints by itself.
global.selectedProject = () => null;
// And a page, whose theme the toolbar reads.
global.window = { api: {} };
const { gitGraphControlBarHtml } = require('../testing/git-graph/markup.tsx');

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

test("with several repositories the toolbar shows each one's checked-out branch in its color, with its name as the tooltip", () => {
  const { state, project } = ggMulti('proj-head-multi', [GG_API, GG_WEB, GG_DOCS]);
  ggFill(state, {
    [GG_API]: { headBranchName: 'main', rawCommits: [ggCommit('a1', '2024-03-01T00:00:00Z')] },
    [GG_WEB]: { headBranchName: 'release/2', rawCommits: [ggCommit('b1', '2024-03-02T00:00:00Z')] },
    [GG_DOCS]: { headBranchName: null, headHash: 'dddddddd1', rawCommits: [ggCommit('dddddddd1', '2024-03-03T00:00:00Z')] },
  });
  const html = gitGraphControlBarHtml(project, state);
  const chips = [...html.matchAll(/<span class="gg-head-branch" title="([^"]*)" style="--repo-color:(#[0-9a-f]{6})">/g)].map((m) => [m[1], m[2]]);
  const colors = global.gitRepoColors(project, state.repositories);
  assert.deepEqual(chips, [
    ['api: main', colors[GG_API]],
    ['web: release/2', colors[GG_WEB]],
    ['docs: detached at ddddddd', colors[GG_DOCS]],
  ]);
  assert.doesNotMatch(html, /id="gg-show-remote"/);
  assert.match(html, /<span>All branches<\/span>/);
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
  global.localStorage = {
    setItem() {},
    getItem() {
      return null;
    },
  };
  global.window = {
    innerHeight: 900,
    api: {
      setGitGraphRepoConfig: (_id, folder, patch) => {
        patched.push([folder, patch]);
        return Promise.resolve({ ok: true, config: { ...patch } });
      },
      getProjectGitGraph: (_id, folder, opts) => {
        asked.push([folder, opts.showRemote]);
        return Promise.resolve({ ok: true, commits: [], refs: ggNoRefs(), hasMore: false });
      },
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
  assert.deepEqual(patched.map((p) => p[0]).sort(), [GG_API, GG_WEB]);
  assert.ok(patched.every((p) => p[1].showRemoteBranches === false));
  assert.deepEqual(asked.map((a) => a[0]).sort(), [GG_API, GG_WEB]);
  assert.ok(
    asked.every((a) => a[1] === false),
    'both are asked without remote branches',
  );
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
      onGitGraphRepoChanged: (cb) => {
        watcherCallback = cb;
      },
      getProjectGitGraph: (_id, folder, opts) => {
        asked.push([folder, opts.skip, opts.limit]);
        return Promise.resolve({ ok: true, commits: [ggCommit('w-new', '2024-03-01T00:00:00Z')], refs: ggNoRefs(), hasMore: false });
      },
    },
  };
  global.selectedProject = () => project;
  global.projectTab = () => 'git';
  global.projectGitView = () => 'history';
  const freshView = require(modulePath);
  try {
    const state = freshView.gitGraphState(project.id);
    state.repositories = [GG_API, GG_WEB, GG_DOCS].map((p) => ({ path: p, git: true }));
    state.selectedRepo = GG_API;
    state.selectedRepos = [GG_API, GG_WEB];
    freshView.gitGraphSyncSlices(state, freshView.gitGraphShownRepos(state));
    for (const slice of state.slices.values()) {
      slice.rawCommits = [ggCommit(`${slice.tag}-1`, '2024-03-01T00:00:00Z')];
      slice.configLoaded = true;
    }
    freshView.gitGraphRecomputeLayout(state);
    freshView.gitGraphEnsureWatcherBound();

    watcherCallback(GG_WEB, { workingTree: true });
    await flush();
    assert.deepEqual(asked, [[GG_WEB, 0, 150]], 'one slice, quietly, as many commits as it holds (at least its share of a page)');
    assert.deepEqual(state.rows.map((r) => r.hash).sort(), ['r0:r0-1', 'r1:w-new'], "the answer replaced that repository's commits only");

    asked.length = 0;
    watcherCallback(GG_DOCS, {});
    await flush();
    assert.deepEqual(asked, [], 'a repository that is not shown changes nothing');
  } finally {
    delete require.cache[modulePath];
  }
});

test("ticking a tab's checkbox shows another repository, clears the record and the ticks, and remembers the selection", async () => {
  const project = { id: 'proj-toggle', folders: [GG_API, GG_WEB, GG_DOCS].map((p) => ({ path: p })) };
  const state = view.gitGraphState(project.id);
  state.repositories = [GG_API, GG_WEB, GG_DOCS].map((p) => ({ path: p, git: true }));
  state.selectedRepo = GG_API;
  state.selectedRepos = [GG_API];
  state.rows = [ggCommit('a1', '2024-03-01T00:00:00Z')];
  state.selectedHash = 'a1';
  state.detailsData = { mode: 'single', hash: 'a1', kind: 'commit' };
  state.checkedHashes = new Set(['a1']);
  const saved = {};
  global.localStorage = {
    setItem: (k, v) => {
      saved[k] = v;
    },
    getItem: (k) => saved[k] || null,
  };
  const asked = [];
  global.window = {
    api: {
      getProjectGitGraph: (_id, folder) => {
        asked.push(folder);
        return Promise.resolve({ ok: true, commits: [ggCommit(`${folder.slice(-3)}1`, '2024-03-01T00:00:00Z')], refs: ggNoRefs(), hasMore: false });
      },
    },
  };
  const body = fakeElement();
  const repos = state.repositories;

  assert.equal(
    view.gitGraphChangeSelection(project, state, body, () => global.gitRepoToggle(state, repos, repos[2])),
    true,
  );
  assert.deepEqual(state.selectedRepos, [GG_API, GG_DOCS]);
  assert.equal(state.detailsData, null);
  assert.equal(state.selectedHash, null);
  assert.equal(state.checkedHashes.size, 0);
  assert.equal(JSON.parse(saved['gitGraph.ui.proj-toggle']).selectedRepos.join(), `${GG_API},${GG_DOCS}`);
  assert.equal(JSON.parse(saved['gitGraph.ui.proj-toggle']).selectedRepo, GG_API);
  await flush();
  assert.deepEqual(asked.sort(), [GG_API, GG_DOCS]);
  assert.deepEqual(state.rows.map((r) => r.hash).sort(), ['r0:api1', 'r2:ocs1'].sort());

  // Taking away the last one shown changes nothing.
  assert.equal(
    view.gitGraphChangeSelection(project, state, body, () => global.gitRepoToggle(state, repos, repos[0])),
    true,
    'api goes, docs stays',
  );
  assert.equal(state.selectedRepo, GG_DOCS, 'the first one left becomes the primary');
  assert.deepEqual(state.selectedRepos, [GG_DOCS]);
  assert.equal(
    view.gitGraphChangeSelection(project, state, body, () => global.gitRepoToggle(state, repos, repos[2])),
    false,
  );
  await flush();

  // A name click shows that repository alone, and the table is a plain one again: plain hashes, no slices.
  asked.length = 0;
  assert.equal(
    view.gitGraphChangeSelection(project, state, body, () => global.gitRepoSelectOnly(state, repos, repos[1])),
    true,
  );
  await flush();
  assert.deepEqual(state.selectedRepos, [GG_WEB]);
  assert.deepEqual(asked, [GG_WEB]);
  assert.equal(state.slices.size, 0);
  assert.deepEqual(
    state.rows.map((r) => r.hash),
    ['web1'],
  );
});
