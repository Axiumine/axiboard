// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab: the History of several repositories.
const srcPaths = require('../testing/paths');
const { fakeElement, GG_API, GG_WEB, GG_DOCS, ggNoRefs, ggCommit, ggMulti, ggFill, flush } = require('./helpers/git-graph-view-rig');
Object.assign(global, require('../testing/git-graph/markup.tsx'));
const { realBody } = require('../testing/git-graph/dom');
const { test } = require('node:test');
const assert = require('node:assert/strict');

// The tab is the TypeScript modules of src/renderer/views/git-graph (R12a):
// index.ts gathers what project-git-graph-view.js exported.
const GG_VIEW = srcPaths.file('src/renderer/views/git-graph/index.ts');
const render = require(srcPaths.file('src/renderer/views/git-graph/render.ts'));

const view = require(GG_VIEW);

// What these tests ran with when they shared one file: no project on screen, so no load paints by itself.
global.selectedProject = () => null;
const { gitGraphControlBarHtml, gitGraphDetailsBodyHtml, gitGraphCompareButtonsHtml } = require('../testing/git-graph/markup.tsx');

test('a row key names its repository and round-trips; a plain hash has no tag', () => {
  assert.equal(render.gitGraphRepoKey('r1', 'abc'), 'r1:abc');
  assert.deepEqual(render.gitGraphSplitKey('r1:abc'), { tag: 'r1', sha: 'abc' });
  assert.deepEqual(render.gitGraphSplitKey('r12:#uncommitted'), { tag: 'r12', sha: '#uncommitted' });
  assert.deepEqual(render.gitGraphSplitKey('abc'), { tag: null, sha: 'abc' });
  assert.deepEqual(render.gitGraphSplitKey('#uncommitted'), { tag: null, sha: '#uncommitted' });
  assert.equal(render.gitGraphPlainHash('r3:abc'), 'abc');
  assert.equal(render.gitGraphPlainHash('abc'), 'abc');
  const rows = render.gitGraphNamespaceRows(
    [
      { hash: '#uncommitted', parents: ['h'], kind: 'uncommitted' },
      { hash: 's', parents: ['h'], kind: 'stash' },
      { hash: 'h', parents: [] },
    ],
    'r0',
    GG_API,
  );
  assert.deepEqual(
    rows.map((r) => r.hash),
    ['r0:#uncommitted', 'r0:s', 'r0:h'],
  );
  assert.deepEqual(
    rows.map((r) => r.parents),
    [['r0:h'], ['r0:h'], []],
  );
  assert.deepEqual(
    rows.map((r) => r.sha),
    ['#uncommitted', 's', 'h'],
  );
  assert.ok(rows.every((r) => r.repoPath === GG_API && r.repoTag === 'r0'));
  assert.deepEqual(
    rows.map((r) => render.gitGraphSplitKey(r.hash).sha),
    ['#uncommitted', 's', 'h'],
    'the key goes back to the hash git knows',
  );
});

test('merging repositories: the same hash twice, both Uncommitted rows on top, a tail held below the frontier', () => {
  const same = ggCommit('aaaa111', '2024-03-01T00:00:00Z');
  const slice = (tag, path, rawCommits, extra) => ({ tag, path, rawCommits, stashes: [], uncommitted: { changeCount: 1 }, headHash: rawCommits[0].hash, hasMore: false, ...extra });
  const api = [ggCommit('a2', '2024-03-05T00:00:00Z', ['aaaa111']), same];
  const web = [ggCommit('b2', '2024-03-04T00:00:00Z', ['aaaa111']), ggCommit('b1', '2024-03-03T00:00:00Z', ['aaaa111']), { ...same }];

  const all = render.gitGraphMergeSlices([slice('r0', GG_API, api), slice('r1', GG_WEB, web)], 'date');
  assert.deepEqual(
    all.rows.map((r) => r.hash),
    ['r0:#uncommitted', 'r1:#uncommitted', 'r0:a2', 'r1:b2', 'r1:b1', 'r0:aaaa111', 'r1:aaaa111'],
  );
  assert.deepEqual(
    all.rows.filter((r) => r.kind === 'uncommitted').map((r) => r.sha),
    ['#uncommitted', '#uncommitted'],
  );
  assert.deepEqual(all.rows.find((r) => r.hash === 'r1:#uncommitted').parents, ['r1:b2'], "each Uncommitted row hangs off its own repository's HEAD");
  assert.equal(all.hasMore, false);
  assert.deepEqual(all.held, { r0: 0, r1: 0 });

  // api has more to load and is used up: web's last commit waits (it could come after something api has not loaded).
  const frontier = render.gitGraphMergeSlices([slice('r0', GG_API, api, { hasMore: true }), slice('r1', GG_WEB, web)], 'date');
  assert.deepEqual(
    frontier.rows.map((r) => r.hash),
    ['r0:#uncommitted', 'r1:#uncommitted', 'r0:a2', 'r1:b2', 'r1:b1', 'r0:aaaa111'],
  );
  assert.deepEqual(frontier.held, { r0: 0, r1: 1 });
  assert.equal(frontier.hasMore, true);
  assert.deepEqual(frontier.lists, [
    { key: 'r0', hasMore: true },
    { key: 'r1', hasMore: false },
  ]);
});

test('the author-date order ranks rows by their author date', () => {
  const a = { ...ggCommit('a1', '2024-01-01T00:00:00Z'), authorDate: '2024-06-01T00:00:00Z' };
  const b = ggCommit('b1', '2024-03-01T00:00:00Z');
  const slices = [
    { tag: 'r0', path: GG_API, rawCommits: [a], stashes: [], uncommitted: null, headHash: 'a1', hasMore: false },
    { tag: 'r1', path: GG_WEB, rawCommits: [b], stashes: [], uncommitted: null, headHash: 'b1', hasMore: false },
  ];
  assert.deepEqual(
    render.gitGraphMergeSlices(slices, 'date').rows.map((r) => r.hash),
    ['r1:b1', 'r0:a1'],
  );
  assert.deepEqual(
    render.gitGraphMergeSlices(slices, 'author-date').rows.map((r) => r.hash),
    ['r0:a1', 'r1:b1'],
  );
});

test('which repositories are shown: the selected ones in the order of the tabs, the primary alone otherwise', () => {
  const { state } = ggMulti('proj-shown-1', [GG_DOCS, GG_API]);
  assert.deepEqual(
    view.gitGraphShownRepos(state).map((r) => r.path),
    [GG_API, GG_DOCS],
    'the order of the tabs, not of the clicks',
  );
  assert.equal(view.gitGraphIsMulti(state), true);
  assert.equal(view.gitGraphRepoTag(state, GG_DOCS), 'r2');
  assert.equal(view.gitGraphRepoByTag(state, 'r1').path, GG_WEB);

  state.selectedRepos = [];
  assert.deepEqual(
    view.gitGraphShownRepos(state).map((r) => r.path),
    [GG_DOCS],
    'nothing selected: the primary',
  );
  assert.equal(view.gitGraphIsMulti(state), false);

  // A folder that is not a repository is not shown among the others.
  state.repositories[1].git = false;
  state.selectedRepos = [GG_API, GG_WEB];
  state.selectedRepo = GG_API;
  assert.deepEqual(
    view.gitGraphShownRepos(state).map((r) => r.path),
    [GG_API],
  );
});

test('the History paints repository tabs with a checkbox each; the table of several is marked for the column', () => {
  const { state, project } = ggMulti('proj-tabs-1');
  ggFill(state, {
    [GG_API]: { rawCommits: [ggCommit('a1', '2024-03-02T00:00:00Z')], headHash: 'a1' },
    [GG_WEB]: { rawCommits: [ggCommit('b1', '2024-03-01T00:00:00Z')], headHash: 'b1' },
  });
  state.columnWidths = { repo: 140 };
  const body = realBody();
  view.gitGraphPaint(project, state, body);
  assert.match(body.innerHTML, /class="gg-repo-picker gg-repo-picker--multi is-multi"/);
  assert.equal([...body.innerHTML.matchAll(/class="gg-repo-check"/g)].length, 3);
  assert.match(body.innerHTML, /class="gg-table-wrap gg-no-select gg-multi-repo" style="--gg-repo-col: ?140px/);

  state.selectedRepos = [GG_API];
  state.columnWidths = {};
  view.gitGraphPaint(project, state, body);
  assert.doesNotMatch(body.innerHTML, /gg-multi-repo/);
  assert.match(body.innerHTML, /class="gg-repo-picker gg-repo-picker--multi"/, 'with one shown, the checkboxes are still there to add another');
});

test('each repository is asked for its own branches, and Load More only for the ones the merge needs', async () => {
  const { state, project } = ggMulti('proj-load-multi');
  state.loadMore = 2;
  state.branchSelection = ['main'];
  state.tagSelection = 'all';
  const calls = [];
  const answers = {
    [GG_API]: [ggCommit('a3', '2024-03-10T00:00:00Z', ['a2']), ggCommit('a2', '2024-03-09T00:00:00Z', ['a1']), ggCommit('a1', '2024-03-08T00:00:00Z')],
    [GG_WEB]: [ggCommit('b2', '2024-03-07T00:00:00Z', ['b1']), ggCommit('b1', '2024-03-06T00:00:00Z')],
  };
  global.window = {
    api: {
      getGitGraphRepoConfig: (_id, folder) => Promise.resolve({ ok: true, config: folder === GG_WEB ? { branchDropdownSelection: ['develop', 'origin/develop'], showStashes: false } : { branchDropdownSelection: ['main'] } }),
      getProjectGitGraph: (_id, folder, opts) => {
        calls.push({ folder, ...opts });
        const all = answers[folder];
        const page = all.slice(opts.skip, opts.skip + opts.limit);
        return Promise.resolve({ ok: true, commits: page, refs: { heads: [{ name: 'main', hash: all[0].hash, isHead: true }], remotes: [], tags: [] }, hasMore: opts.skip + opts.limit < all.length });
      },
    },
  };
  const body = fakeElement();
  await view.gitGraphLoadGraph(project, state, body, { reset: true });
  await flush();

  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map((c) => c.folder).sort(), [GG_API, GG_WEB]);
  const web = calls.find((c) => c.folder === GG_WEB);
  assert.deepEqual(web.branches, ['develop', 'origin/develop'], "the repository's own saved branches");
  assert.equal(web.showStashes, false, 'and its own display settings');
  assert.deepEqual(calls.find((c) => c.folder === GG_API).branches, ['main']);
  assert.equal(web.limit, 150, 'the initial load shared out: max(100, 300 / 2) each');
  assert.equal(web.skip, 0);
  // Both fit in the first page of each (limit 100 vs 3 and 2 commits): everything is loaded.
  assert.deepEqual(
    state.rows.map((r) => r.hash),
    ['r0:a3', 'r0:a2', 'r0:a1', 'r1:b2', 'r1:b1'],
  );

  // Force the frontier: api says it has more, so web's commits older than api's last wait.
  calls.length = 0;
  answers[GG_API].push(ggCommit('a0', '2024-03-01T00:00:00Z'));
  state.initialLoad = 1; // per repository: max(100, ...) stays 100, so give the slices the paging directly
  const api = state.slices.get(GG_API);
  const webSlice = state.slices.get(GG_WEB);
  api.rawCommits = answers[GG_API].slice(0, 3);
  api.hasMore = true;
  webSlice.rawCommits = answers[GG_WEB].slice();
  webSlice.hasMore = true;
  view.gitGraphRecomputeLayout(state);
  assert.deepEqual(
    state.rows.map((r) => r.hash),
    ['r0:a3', 'r0:a2', 'r0:a1'],
    'api is used up and has more: web waits',
  );
  assert.deepEqual(state.multiHeld, { r0: 0, r1: 2 });
  assert.equal(state.hasMore, true);

  await view.gitGraphLoadGraph(project, state, body, { reset: false });
  // web holds 2 rows (not fewer than the batch of 2): only api is asked, from the commits it holds.
  assert.deepEqual(
    calls.map((c) => [c.folder, c.skip, c.limit, c.refsUnchanged]),
    [[GG_API, 3, 2, true]],
  );
  // web is used up and has more too: api's new commit is older than anything web may still have, so it waits in its turn.
  assert.deepEqual(
    state.rows.map((r) => r.hash),
    ['r0:a3', 'r0:a2', 'r0:a1', 'r1:b2', 'r1:b1'],
  );
  assert.deepEqual(state.multiHeld, { r0: 1, r1: 0 });
  assert.equal(state.hasMore, true);
  assert.equal(state.slices.get(GG_API).rawCommits.length, 4, 'but it is loaded');
});

test('a repository that cannot be read does not blank the table: a strip with Retry, the others stay', async () => {
  const { state, project } = ggMulti('proj-slice-error');
  let webFails = true;
  global.window = {
    api: {
      getProjectGitGraph: (_id, folder) => (folder === GG_WEB && webFails ? Promise.resolve({ ok: false, error: 'not a git repository' }) : Promise.resolve({ ok: true, commits: [ggCommit(folder === GG_WEB ? 'b1' : 'a1', '2024-03-01T00:00:00Z')], refs: ggNoRefs(), hasMore: false })),
    },
  };
  const body = realBody();
  global.selectedProject = () => project;
  global.projectTab = () => 'git';
  global.projectGitView = () => 'history';
  await view.gitGraphLoadGraph(project, state, body, { reset: true });
  await flush();
  assert.deepEqual(
    state.rows.map((r) => r.hash),
    ['r0:a1'],
  );
  assert.equal(state.error, '', 'one failing repository is not the whole view failing');
  assert.match(body.innerHTML, /gg-slice-errors/);
  assert.match(body.innerHTML, /<strong>web<\/strong> could not be read: not a git repository/);
  assert.match(body.innerHTML, /class="ws-btn gg-slice-retry" data-path="\/code\/web"/);
  assert.match(body.innerHTML, /gg-cell-repo/, 'the rows of the other are still there');

  webFails = false;
  await view.gitGraphReloadSlice({ project, state, body }, GG_WEB, {});
  assert.deepEqual(state.rows.map((r) => r.hash).sort(), ['r0:a1', 'r1:b1']);
  assert.doesNotMatch(body.innerHTML, /gg-slice-errors/);

  // All of them failing is the ordinary full error.
  global.window = { api: { getProjectGitGraph: () => Promise.resolve({ ok: false, error: 'boom' }) } };
  await view.gitGraphLoadGraph(project, state, body, { reset: true });
  await flush();
  assert.equal(state.error, 'api: boom; web: boom');
  assert.match(body.innerHTML, /Git Graph could not load these repositories/);
});

test('a stale answer of one repository is dropped, the newer one wins', async () => {
  const { state, project } = ggMulti('proj-slice-stale');
  const waiting = [];
  global.window = { api: { getProjectGitGraph: (_id, folder) => new Promise((resolve) => waiting.push({ folder, resolve })) } };
  const body = fakeElement();
  const first = view.gitGraphLoadGraph(project, state, body, { reset: true });
  await flush();
  const second = view.gitGraphLoadGraph(project, state, body, { reset: true });
  await flush();
  const answer = (folder, hash) => ({ ok: true, commits: [ggCommit(hash, '2024-03-01T00:00:00Z')], refs: ggNoRefs(), hasMore: false });
  const [firstApi, firstWeb, secondApi, secondWeb] = waiting;
  secondApi.resolve(answer(GG_API, 'new-a'));
  secondWeb.resolve(answer(GG_WEB, 'new-b'));
  await second;
  firstApi.resolve(answer(GG_API, 'old-a'));
  firstWeb.resolve(answer(GG_WEB, 'old-b'));
  await first;
  assert.deepEqual(state.rows.map((r) => r.hash).sort(), ['r0:new-a', 'r1:new-b']);
});

test("the menu of a row carries the plain hashes and its own repository's refs, remotes and HEAD", () => {
  const { state, project } = ggMulti('proj-menu-multi');
  const tagged = ggCommit('b2', '2024-03-04T00:00:00Z', ['b1'], { refs: { heads: ['main'], remotes: [], tags: ['v1'] }, isHead: true });
  ggFill(state, {
    [GG_API]: {
      rawCommits: [ggCommit('a1', '2024-03-05T00:00:00Z')],
      headHash: 'a1',
      headBranchName: 'trunk',
      refs: { heads: [{ name: 'trunk', hash: 'a1', isHead: true }], remotes: [], tags: [{ name: 'v1', hash: 'a1', annotated: false }] },
      remotes: [{ name: 'origin' }],
      branchSelection: 'all',
    },
    [GG_WEB]: {
      rawCommits: [tagged, ggCommit('b1', '2024-03-03T00:00:00Z')],
      headHash: 'b2',
      headBranchName: 'main',
      refs: {
        heads: [
          { name: 'main', hash: 'b2', isHead: true },
          { name: 'dev', hash: 'b1' },
        ],
        remotes: [],
        tags: [{ name: 'v1', hash: 'b2', annotated: true }],
      },
      remotes: [{ name: 'upstream' }],
      branchSelection: ['main'],
      uncommitted: { changeCount: 2, changes: [{ path: 'x', status: 'untracked' }] },
    },
  });
  const body = fakeElement();
  const web = state.repositories.find((r) => r.path === GG_WEB);

  const commit = view.gitGraphBuildMenuCtx({ project, state, body }, web, { kind: 'commit', hash: 'r1:b2' });
  assert.equal(commit.folderPath, GG_WEB);
  assert.deepEqual(commit.commit, { hash: 'b2', shortHash: 'b2', subject: 'Commit b2', parents: ['b1'], children: [] });
  assert.deepEqual(commit.head, { hash: 'b2', branch: 'main' });
  assert.deepEqual(commit.remotes, [{ name: 'upstream' }]);
  assert.deepEqual(
    commit.localBranches.map((b) => b.name),
    ['main', 'dev'],
  );
  assert.deepEqual(commit.selectedBranchKeys, ['main']);
  assert.equal(commit.defaultRemoteName, 'upstream');
  assert.equal(commit.hasUntrackedFiles, true, 'the uncommitted changes of that repository');

  const parent = view.gitGraphBuildMenuCtx({ project, state, body }, web, { kind: 'commit', hash: 'r1:b1' });
  assert.deepEqual(parent.commit.children, [{ hash: 'b2', parents: ['b1'] }], 'children come back as plain hashes');

  const tag = view.gitGraphBuildMenuCtx({ project, state, body }, web, { kind: 'tag', refName: 'v1', hash: 'r1:b2' });
  assert.deepEqual(tag.tag, { name: 'v1', hash: 'b2', annotated: true }, "the tag of the row's repository, not the primary's");
  const branch = view.gitGraphBuildMenuCtx({ project, state, body }, web, { kind: 'branch', refType: 'local', refName: 'main', hash: 'r1:b2' });
  assert.deepEqual(branch.localBranch, { name: 'main', hash: 'b2' });
  const stash = view.gitGraphBuildMenuCtx({ project, state, body }, web, { kind: 'stash', hash: 'r1:zz' });
  assert.deepEqual(stash.stash, { hash: 'zz' });

  // What the right-click is about: the row's repository, the record's for files, the primary's for the header.
  assert.equal(view.gitGraphTargetRepo(state, { kind: 'commit', hash: 'r1:b2' }).path, GG_WEB);
  assert.equal(view.gitGraphTargetRepo(state, { kind: 'tag', hash: 'r0:a1' }).path, GG_API);
  assert.equal(view.gitGraphTargetRepo(state, { kind: 'column-header' }).path, GG_API);
  state.detailsData = { mode: 'single', hash: 'r1:b2', kind: 'commit', repoPath: GG_WEB, files: [] };
  assert.equal(view.gitGraphTargetRepo(state, { kind: 'file', filePath: 'x' }).path, GG_WEB);
});

test('ticking and comparing from the menu of a row speaks keys to the History and plain hashes to the menu', () => {
  const { state, project } = ggMulti('proj-menu-compare');
  ggFill(state, {
    [GG_API]: { rawCommits: [ggCommit('a2', '2024-03-05T00:00:00Z', ['a1']), ggCommit('a1', '2024-03-04T00:00:00Z')], headHash: 'a2' },
    [GG_WEB]: { rawCommits: [ggCommit('b1', '2024-03-03T00:00:00Z')], headHash: 'b1' },
  });
  const body = fakeElement();
  const api = state.repositories.find((r) => r.path === GG_API);
  const web = state.repositories.find((r) => r.path === GG_WEB);
  state.checkedHashes = new Set(['r0:a1']);
  const ctx = view.gitGraphBuildMenuCtx({ project, state, body }, api, { kind: 'commit', hash: 'r0:a2' });
  assert.equal(ctx.isChecked('a1'), true);
  assert.equal(ctx.isChecked('a2'), false);
  assert.deepEqual(ctx.compareBase, { hash: 'a1', label: 'a1' }, 'the ticked commit of this repository, by its plain hash');
  const other = view.gitGraphBuildMenuCtx({ project, state, body }, web, { kind: 'commit', hash: 'r1:b1' });
  assert.equal(other.compareBase, null, 'no base to compare with in another repository');
  assert.equal(other.isChecked('a1'), false, 'a1 of the other repository is not b1 of this one');
});

test('Compare refuses commits of different repositories and compares those of one', () => {
  const { state, project } = ggMulti('proj-compare-mixed');
  ggFill(state, {
    [GG_API]: { rawCommits: [ggCommit('a2', '2024-03-05T00:00:00Z', ['a1']), ggCommit('a1', '2024-03-04T00:00:00Z')], headHash: 'a2' },
    [GG_WEB]: { rawCommits: [ggCommit('b1', '2024-03-03T00:00:00Z')], headHash: 'b1' },
  });
  state.selecting = true;
  state.checkedHashes = new Set(['r0:a2', 'r1:b1']);
  assert.equal(view.gitGraphCompareSpec(project, state), null);
  const slot = gitGraphCompareButtonsHtml(2, { mixed: true });
  assert.match(slot, /id="gg-compare-btn"[^>]*disabled/);
  assert.match(slot, /Compare works within one repository/);
  const bar = gitGraphControlBarHtml(project, state);
  assert.match(bar, /id="gg-compare-btn"[^>]*disabled/, 'the toolbar shows it disabled');
  assert.match(bar, /Compare 2/);

  // Ctrl/Cmd+click on a commit of another repository does not compare either.
  state.checkedHashes = new Set();
  state.selectedHash = 'r0:a2';
  assert.equal(view.gitGraphCompareWithSelected(project, state, fakeElement(), 'r1:b1'), false);
  assert.equal(state.selectedHash, 'r0:a2', 'and leaves the open record alone');

  // Two of one repository: enabled, with the repository's path and plain hashes, the older first.
  state.checkedHashes = new Set(['r0:a2', 'r0:a1']);
  const spec = view.gitGraphCompareSpec(project, state);
  assert.equal(spec.repoPath, GG_API);
  assert.deepEqual(spec.hashes, ['a1', 'a2']);
  assert.deepEqual(spec.labels, ['a1', 'a2']);
  assert.doesNotMatch(gitGraphControlBarHtml(project, state), /id="gg-compare-btn"[^>]*disabled/);
});

test('a commit opens its record in its own repository, with the plain hash; files, revisions and menus follow that repository', async () => {
  const { state, project } = ggMulti('proj-details-multi');
  ggFill(state, {
    [GG_API]: { rawCommits: [ggCommit('a1', '2024-03-05T00:00:00Z')], headHash: 'a1' },
    [GG_WEB]: { rawCommits: [ggCommit('b2', '2024-03-04T00:00:00Z', ['b1']), ggCommit('b1', '2024-03-03T00:00:00Z')], headHash: 'b2', uncommitted: { changeCount: 1 } },
  });
  state.selectedRepo = GG_API;
  const calls = [];
  global.window = {
    api: {
      getGitGraphCommitDetail: (...args) => {
        calls.push(['commit', ...args]);
        return Promise.resolve({ ok: true, commit: { hash: 'b2', parents: ['b1'], shortHash: 'b2' }, files: [{ path: 'src/x.js', status: 'modified' }] });
      },
      getGitGraphCompareDetail: (...args) => {
        calls.push(['compare', ...args]);
        return Promise.resolve({ ok: true, files: [] });
      },
    },
  };
  const body = fakeElement();
  const row = state.rows.find((r) => r.hash === 'r1:b2');
  view.gitGraphOpenDetails(project, state, body, row);
  await flush();
  assert.deepEqual(calls[0], ['commit', 'proj-details-multi', GG_WEB, 'b2']);
  assert.equal(state.detailsData.repoPath, GG_WEB);
  assert.equal(state.detailsData.hash, 'r1:b2', "the record is the row's");
  assert.equal(view.gitGraphIsOpenRecord(state, 'r1:b2'), true);
  assert.equal(view.gitGraphDetailsRepo(state).path, GG_WEB, 'not the primary');

  assert.deepEqual(view.gitGraphFileRevs(state, 'diff'), { fromRev: 'b2^', toRev: 'b2' });
  assert.deepEqual(view.gitGraphFileRevs(state, 'revision'), { fromRev: null, toRev: 'b2' });
  const file = view.gitGraphBuildFileCtx(state, 'src/x.js');
  assert.equal(file.absolutePath, `${GG_WEB}/src/x.js`);
  assert.equal(file.revisionHash, 'b2');
  const spec = view.gitGraphFileWindowSpec(state, { repoPath: GG_WEB, path: 'src/x.js', kind: 'diff', fromRev: 'b2^', toRev: 'b2' });
  assert.equal(spec.label, 'b2');
  assert.equal(spec.repo, GG_WEB);

  // Its Uncommitted Changes open as the Changes of its own repository, which
  // read them themselves (no comparison asked for here), from its own HEAD.
  calls.length = 0;
  view.gitGraphOpenDetails(
    project,
    state,
    body,
    state.rows.find((r) => r.hash === 'r1:#uncommitted'),
  );
  await flush();
  assert.deepEqual(calls, []);
  assert.equal(state.detailsData.kind, 'uncommitted');
  assert.equal(state.detailsData.repoPath, GG_WEB);
  assert.equal(state.detailsLoading, false);
  assert.deepEqual(view.gitGraphFileRevs(state, 'diff'), { fromRev: 'b2', toRev: null });
  assert.equal(view.gitGraphFileRevs(state, 'revision'), null);

  // A comparison names its repository and sends plain hashes.
  calls.length = 0;
  view.gitGraphOpenComparison(project, state, body, { fromHash: 'r1:b1', toHash: 'r1:b2' });
  await flush();
  assert.deepEqual(calls[0], ['compare', 'proj-details-multi', GG_WEB, 'b1', 'b2']);
  assert.equal(state.detailsData.repoPath, GG_WEB);
  assert.match(gitGraphDetailsBodyHtml(state), /Displaying all changes from <span class="mono">b1<\/span> to <span class="mono">b2<\/span>/);
});

test('with one repository shown, a record stores no repository and speaks the hash as it is', async () => {
  const state = view.gitGraphState('proj-details-single');
  state.repositories = [
    { path: GG_API, git: true },
    { path: GG_WEB, git: true },
  ];
  state.selectedRepo = GG_WEB;
  state.selectedRepos = [GG_WEB];
  const calls = [];
  global.window = {
    api: {
      getGitGraphCommitDetail: (...args) => {
        calls.push(args);
        return Promise.resolve({ ok: true, commit: { hash: 'c1' }, files: [] });
      },
    },
  };
  view.gitGraphOpenDetails({ id: 'proj-details-single' }, state, fakeElement(), { hash: 'c1', kind: 'commit' });
  await flush();
  assert.deepEqual(calls[0], ['proj-details-single', GG_WEB, 'c1']);
  assert.equal('repoPath' in state.detailsData, false);
  assert.equal(view.gitGraphDetailsRepo(state).path, GG_WEB);
});
