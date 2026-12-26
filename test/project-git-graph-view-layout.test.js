// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab: layout, find, Escape, a stale cache, arrow keys, double clicks and context menus.
const srcPaths = require('../testing/paths');
const { fakeElement } = require('../testing/git-graph/view-rig');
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

const view = require(GG_VIEW);

function fakeTargetElement(attrs, href) {
  const dataset = { ...attrs };
  const el = {
    dataset,
    getAttribute(name) { return name === 'href' ? (href || null) : null; },
    href,
    closest(selector) {
      return selector === '[data-gg-kind]' && dataset.ggKind ? el : null;
    },
  };
  return el;
}

// === Pure helpers: project-git-graph-view.js ===

test('gitGraphFindMatches: matches message/date/author/hash/branch/tag substrings', () => {
  const rows = [
    { hash: 'aa11', subject: 'Fix login bug', authorName: 'Ada', authorDate: '2024-05-01T00:00:00Z', refs: { heads: [], remotes: [], tags: [] } },
    { hash: 'bb22', subject: 'Unrelated', authorName: 'Grace', authorDate: '2024-05-02T00:00:00Z', refs: { heads: ['release-login'], remotes: [], tags: [] } },
    { hash: 'cc33', subject: 'Nothing matches here', authorName: 'Bob', authorDate: '2024-05-03T00:00:00Z', refs: { heads: [], remotes: [], tags: ['login-tag'] } },
  ];
  assert.deepEqual(view.gitGraphFindMatches(rows, 'login', false), [0, 1, 2]);
  assert.deepEqual(view.gitGraphFindMatches(rows, 'ada', false), [0]);
  assert.deepEqual(view.gitGraphFindMatches(rows, 'Ada', true), [0]);
  assert.deepEqual(view.gitGraphFindMatches(rows, 'ada', true), []);
  assert.deepEqual(view.gitGraphFindMatches(rows, '', false), []);
});

test('gitGraphHandleEscapePriority closes dialog, then menu, then details, then Find, in that order', () => {
  const order = [];
  view.gitGraphHandleEscapePriority({
    closeDialog: () => { order.push('dialog'); return true; },
    closeMenu: () => { order.push('menu'); return true; },
    closeDetails: () => { order.push('details'); return true; },
  });
  assert.deepEqual(order, ['dialog']);

  order.length = 0;
  const result = view.gitGraphHandleEscapePriority({
    closeDialog: () => false,
    closeMenu: () => { order.push('menu'); return true; },
    closeDetails: () => { order.push('details'); return true; },
  });
  assert.deepEqual(order, ['menu']);
  assert.equal(result, 'menu');

  order.length = 0;
  view.gitGraphHandleEscapePriority({
    closeDialog: () => false,
    closeMenu: () => false,
    closeDetails: () => { order.push('details'); return true; },
  });
  assert.deepEqual(order, ['details']);

  order.length = 0;
  const findResult = view.gitGraphHandleEscapePriority({
    closeDialog: () => false,
    closeMenu: () => false,
    closeDetails: () => false,
    closeFind: () => { order.push('find'); return true; },
  });
  assert.deepEqual(order, ['find'], 'Escape closes the Find widget when nothing higher-priority is open');
  assert.equal(findResult, 'find');
});

// === A stale repositories cache is refreshed on tab re-entry ===

test('gitGraphSameStringSet compares two path lists regardless of order', () => {
  assert.equal(view.gitGraphSameStringSet(['a', 'b'], ['b', 'a']), true);
  assert.equal(view.gitGraphSameStringSet(['a'], ['a', 'b']), false);
});

test('renderProjectGitGraphTab notices a folder attached elsewhere and refreshes the repo list without losing the loaded graph', async () => {
  const project = { id: 'proj-attach-1', root: '/repo-a', folders: [] };
  const body = fakeElement();
  const calls = [];
  global.document = { addEventListener() {}, removeEventListener() {}, getElementById: () => null };
  global.selectedProject = () => project;
  global.projectTab = () => 'git'; global.projectGitView = () => 'history';
  global.pathBasename = (p) => String(p || '').split('/').filter(Boolean).pop() || '';
  global.window = {
    api: {
      getProjectGitInfo: (id) => {
        calls.push(id);
        const repos = [{ path: '/repo-a', git: true }, ...project.folders.map(f => ({ path: f.path, git: true }))];
        return Promise.resolve({ ok: true, repositories: repos });
      },
    },
  };

  // First render populates the cache with just the root repo.
  view.renderProjectGitGraphTab(project, body);
  await new Promise(resolve => setImmediate(resolve));
  const state = view.gitGraphState(project.id);
  assert.deepEqual(state.repositories.map(r => r.path), ['/repo-a']);
  assert.equal(calls.length, 1);

  // A folder gets attached elsewhere (e.g. from the Settings tab) while this
  // tab isn't the one being painted — project.folders changes, nothing else
  // tells this tab about it.
  project.folders = [{ path: '/repo-b' }];
  state.rows = [{ hash: 'kept' }]; // stands in for an already-loaded graph that must survive the refresh
  view.renderProjectGitGraphTab(project, body);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(state.repositories.map(r => r.path).sort(), ['/repo-a', '/repo-b']);
  assert.equal(calls.length, 2);
  assert.deepEqual(state.rows, [{ hash: 'kept' }], 'the already-loaded graph for the still-selected repo is not thrown away');
});

// === Commit Details arrow-key navigation ===

test('gitGraphSameBranchNeighbor follows the row\'s own same-lane edge for a parent, and the earlier row pointing back at it for a child', () => {
  const state = {
    rows: [{ hash: 'c3' }, { hash: 'c2' }, { hash: 'c1' }],
    layout: [
      { edges: [{ parentHash: 'c2', style: 'same-lane' }] },
      { edges: [{ parentHash: 'c1', style: 'same-lane' }] },
      { edges: [] },
    ],
  };
  assert.equal(view.gitGraphSameBranchNeighbor(state, 'c3', 1), 'c2', 'Down from c3 reaches its parent c2');
  assert.equal(view.gitGraphSameBranchNeighbor(state, 'c1', -1), 'c2', 'Up from c1 reaches its child c2');
  assert.equal(view.gitGraphSameBranchNeighbor(state, 'c1', 1), null, 'the root commit has no parent to follow');
});

test('gitGraphAlternateBranchNeighbor follows a branch-out/merge-in edge instead of the same-lane one', () => {
  const state = {
    rows: [{ hash: 'merge' }, { hash: 'main1' }, { hash: 'feat1' }, { hash: 'base' }],
    layout: [
      { edges: [{ parentHash: 'main1', style: 'same-lane' }, { parentHash: 'feat1', style: 'branch-out' }] },
      { edges: [{ parentHash: 'base', style: 'same-lane' }] },
      { edges: [{ parentHash: 'base', style: 'merge-in' }] },
      { edges: [] },
    ],
  };
  assert.equal(view.gitGraphAlternateBranchNeighbor(state, 'merge', 1), 'feat1', 'the alternate parent at the merge is the other side, not main1');
  assert.equal(view.gitGraphAlternateBranchNeighbor(state, 'base', -1), 'feat1', 'the alternate child of base is the merge-in side, not main1');
});

test('gitGraphMoveDetailsFocus (mode "sameBranch") steps along the loaded window\'s own same-lane edges', () => {
  const state = view.gitGraphState('proj-nav-1');
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  state.rows = [{ hash: 'a', parents: ['b'] }, { hash: 'b', parents: ['c'] }, { hash: 'c', parents: [] }];
  state.layout = [
    { edges: [{ parentHash: 'b', style: 'same-lane' }] },
    { edges: [{ parentHash: 'c', style: 'same-lane' }] },
    { edges: [] },
  ];
  state.selectedHash = 'b';
  const project = { id: 'proj-nav-1' };
  const body = fakeElement();
  global.window = { api: { getGitGraphCommitDetail: () => Promise.resolve({ ok: true, commit: {}, files: [] }) } };

  view.gitGraphMoveDetailsFocus(project, state, body, 1, 'sameBranch');
  assert.equal(state.selectedHash, 'c');
  view.gitGraphMoveDetailsFocus(project, state, body, -1, 'sameBranch');
  assert.equal(state.selectedHash, 'b');
  view.gitGraphMoveDetailsFocus(project, state, body, 1, 'sameBranch');
  view.gitGraphMoveDetailsFocus(project, state, body, 1, 'sameBranch');
  assert.equal(state.selectedHash, 'c', 'stepping past the root is a no-op');
});

test('Escape closes the Find widget when it is the only thing open', () => {
  const state = view.gitGraphState('proj-find-esc-1');
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  state.rows = [];
  state.findOpen = true;
  const project = { id: 'proj-find-esc-1' };
  const body = fakeElement();
  global.window = { api: {} };
  global.document = { addEventListener: (type, fn) => { if (type === 'keydown') global.document._handler = fn; }, removeEventListener() {}, getElementById: () => null };
  global.selectedProject = () => project;
  global.projectTab = () => 'git'; global.projectGitView = () => 'history';

  view.gitGraphBindKeyboard(project, state, body);
  global.document._handler({ key: 'Escape', target: {}, preventDefault() {} });
  assert.equal(state.findOpen, false);
});

test('the keydown handler never fires once the tab is no longer the active one', () => {
  const state = view.gitGraphState('proj-inactive-1');
  state.findOpen = true;
  const project = { id: 'proj-inactive-1' };
  const body = fakeElement();
  global.document = { addEventListener: (type, fn) => { if (type === 'keydown') global.document._handler = fn; }, removeEventListener() {}, getElementById: () => null };
  global.selectedProject = () => project;
  global.projectTab = () => 'files'; // the project view moved to a different tab; #ws-body was never removed from the DOM
  view.gitGraphBindKeyboard(project, state, body);
  global.document._handler({ key: 'Escape', target: {}, preventDefault() {} });
  assert.equal(state.findOpen, true, 'a handler bound while this tab was active must still no-op once the tab changes');
});

test('Ctrl/Cmd+ArrowDown is left alone (never preventDefault-ed) so the app\'s own session-switch shortcut still fires', () => {
  const state = view.gitGraphState('proj-modarrow-1');
  state.rows = [{ hash: 'a' }, { hash: 'b' }];
  state.selectedHash = 'a';
  state.detailsData = { mode: 'single', hash: 'a' };
  const project = { id: 'proj-modarrow-1' };
  const body = fakeElement();
  global.document = { addEventListener: (type, fn) => { if (type === 'keydown') global.document._handler = fn; }, removeEventListener() {}, getElementById: () => null };
  global.selectedProject = () => project;
  global.projectTab = () => 'git'; global.projectGitView = () => 'history';
  global.window = { api: {} };
  view.gitGraphBindKeyboard(project, state, body);
  let prevented = false;
  global.document._handler({ key: 'ArrowDown', metaKey: true, target: {}, preventDefault() { prevented = true; } });
  assert.equal(prevented, false);
  assert.equal(state.selectedHash, 'a', 'a Cmd-held arrow must not move the details focus either');
});

test('gitGraphReadTargetData reads the frozen data-gg-* contract off the carrying element', () => {
  const el = fakeTargetElement({ ggKind: 'remote-branch', ggRefName: 'main', ggRemote: 'origin', ggRefType: 'remote', ggHash: 'deadbeef' });
  const data = view.gitGraphReadTargetData(el);
  assert.equal(data.kind, 'remote-branch');
  assert.equal(data.refName, 'main');
  assert.equal(data.remote, 'origin');
  assert.equal(data.refType, 'remote');
  assert.equal(view.gitGraphReadTargetData({ closest: () => null }), null);
});

test('gitGraphHandleDoubleClick on a commit opens the same in-app Checkout Commit… confirmation the menu uses, never an unconfirmed action', () => {
  const calls = [];
  global.gitGraphShowCheckoutCommitDialog = (params) => { calls.push(params); return Promise.resolve({ ok: true }); };
  try {
    const project = { id: 'p1' };
    const state = view.gitGraphState('proj-dblclick-commit');
    state.rows = [{ hash: 'c0ffee', shortHash: 'c0ffee' }];
    const body = fakeElement();
    const el = fakeTargetElement({ ggKind: 'commit', ggHash: 'c0ffee' });
    const action = view.gitGraphHandleDoubleClick(project, state, body, el, { projectId: 'p1', repoPath: '/repo' });
    assert.equal(action, 'checkoutCommit');
    assert.equal(calls[0].projectId, 'p1');
    assert.equal(calls[0].folderPath, '/repo');
    assert.equal(calls[0].commitHash, 'c0ffee');
  } finally { delete global.gitGraphShowCheckoutCommitDialog; }
});

test('gitGraphHandleDoubleClick checks out a local branch immediately (no confirmation needed), never a remote-branch region', () => {
  const calls = [];
  global.gitGraphRunImmediateAction = (ctx, actionId, params) => { calls.push([ctx.projectId, ctx.folderPath, actionId, params]); return Promise.resolve({ ok: true }); };
  try {
    const project = { id: 'p1' };
    const state = view.gitGraphState('proj-dblclick-branch');
    const body = fakeElement();
    const local = fakeTargetElement({ ggKind: 'branch', ggRefName: 'feature-x' });
    assert.equal(view.gitGraphHandleDoubleClick(project, state, body, local, { projectId: 'p1', repoPath: '/repo' }), 'checkoutBranchImmediate');
    assert.deepEqual(calls[0], ['p1', '/repo', 'checkoutBranchImmediate', { name: 'feature-x' }]);

    calls.length = 0;
    const remote = fakeTargetElement({ ggKind: 'remote-branch', ggRefName: 'feature-x', ggRemote: 'origin' });
    assert.equal(view.gitGraphHandleDoubleClick(project, state, body, remote, { projectId: 'p1', repoPath: '/repo' }), null);
    assert.equal(calls.length, 0);
  } finally { delete global.gitGraphRunImmediateAction; }
});

test('gitGraphHandleDoubleClick on the remote half of a combined pill checks out the matching local branch', () => {
  const calls = [];
  global.gitGraphRunImmediateAction = (ctx, actionId, params) => { calls.push([ctx.projectId, ctx.folderPath, actionId, params]); return Promise.resolve({ ok: true }); };
  try {
    const project = { id: 'p1' };
    const state = view.gitGraphState('proj-dblclick-combined');
    const body = fakeElement();
    const remote = fakeTargetElement({ ggKind: 'remote-branch', ggRefName: 'feature-x', ggRemote: 'origin' });
    const ctx = { projectId: 'p1', repoPath: '/repo', localBranchNames: new Set(['feature-x']) };
    assert.equal(view.gitGraphHandleDoubleClick(project, state, body, remote, ctx), 'checkoutBranchImmediate');
    assert.deepEqual(calls[0], ['p1', '/repo', 'checkoutBranchImmediate', { name: 'feature-x' }]);

    // A bare remote pill with no matching local branch still does nothing.
    calls.length = 0;
    const bareRemote = fakeTargetElement({ ggKind: 'remote-branch', ggRefName: 'no-local', ggRemote: 'origin' });
    assert.equal(view.gitGraphHandleDoubleClick(project, state, body, bareRemote, ctx), null);
    assert.equal(calls.length, 0);
  } finally { delete global.gitGraphRunImmediateAction; }
});

test('gitGraphComputeChildren maps a parent hash to every commit that names it as a parent, including octopus merges', () => {
  const commits = [
    { hash: 'merge', parents: ['a', 'b', 'c'] },
    { hash: 'a', parents: ['root'] },
    { hash: 'b', parents: ['root'] },
    { hash: 'c', parents: ['root'] },
  ];
  const map = view.gitGraphComputeChildren(commits);
  assert.deepEqual(map.get('root').map(c => c.hash).sort(), ['a', 'b', 'c']);
  assert.deepEqual(map.get('a').map(c => c.hash), ['merge']);
  assert.equal(map.has('merge'), false);
});

test('gitGraphAllBranchKeys / gitGraphDefaultRemoteName / gitGraphRemoteBranchesByLocalName', () => {
  const refs = {
    heads: [{ name: 'main', hash: 'h1', isHead: true }, { name: 'dev', hash: 'h2', isHead: false }],
    remotes: [{ remote: 'origin', name: 'main', hash: 'h1' }, { remote: 'upstream', name: 'main', hash: 'h1' }],
  };
  assert.deepEqual(view.gitGraphAllBranchKeys({ refs }), ['main', 'dev', 'origin/main', 'upstream/main']);
  assert.equal(view.gitGraphDefaultRemoteName([{ name: 'upstream' }, { name: 'origin' }]), 'origin');
  assert.equal(view.gitGraphDefaultRemoteName([{ name: 'upstream' }]), 'upstream');
  assert.equal(view.gitGraphDefaultRemoteName([]), null);
  const byLocal = view.gitGraphRemoteBranchesByLocalName(refs);
  assert.equal(byLocal.main.length, 2);
});

test('gitGraphPopulateTargetField fills the one target-specific ctx field git-graph-menus.js expects, per kind', () => {
  const state = {
    rows: [{ hash: 'c1', shortHash: 'c1', subject: 'Do a thing', parents: ['p1'] }],
    childrenByHash: new Map([['p1', [{ hash: 'c1', parents: ['p1'] }]]]),
    refs: { tags: [{ name: 'v1', hash: 'c1', annotated: true }] },
    stashes: [{ hash: 's1', index: 0, branch: 'main', message: 'WIP on main' }],
    detailsData: { mode: 'single', hash: 'c1', kind: 'commit', files: [{ path: 'a/b.txt', status: 'modified' }] },
    repositories: [{ path: '/repo' }],
    selectedRepo: '/repo',
  };

  const commitCtx = {}; view.gitGraphPopulateTargetField(commitCtx, state, { kind: 'commit', hash: 'c1' });
  assert.equal(commitCtx.commit.subject, 'Do a thing');
  assert.equal(commitCtx.commit.children.length, 0); // c1 has no children in this fixture

  const localCtx = {}; view.gitGraphPopulateTargetField(localCtx, state, { kind: 'branch', refType: 'local', refName: 'main', hash: 'h' });
  assert.deepEqual(localCtx.localBranch, { name: 'main', hash: 'h' });
  assert.equal(localCtx.remoteBranch, undefined);

  // The combined pill's *remote* hit-region (data-gg-kind="branch" data-gg-ref-type="remote") must
  // populate remoteBranch, not localBranch — this is the dual-hit-region contract.
  const combinedRemoteCtx = {}; view.gitGraphPopulateTargetField(combinedRemoteCtx, state, { kind: 'branch', refType: 'remote', refName: 'main', remote: 'origin', hash: 'h' });
  assert.deepEqual(combinedRemoteCtx.remoteBranch, { remote: 'origin', name: 'main', hash: 'h' });
  assert.equal(combinedRemoteCtx.localBranch, undefined);

  const tagCtx = {}; view.gitGraphPopulateTargetField(tagCtx, state, { kind: 'tag', refName: 'v1', hash: 'c1' });
  assert.equal(tagCtx.tag.name, 'v1');
  assert.equal(tagCtx.tag.annotated, true);

  const stashCtx = {}; view.gitGraphPopulateTargetField(stashCtx, state, { kind: 'stash', hash: 's1' });
  assert.equal(stashCtx.stash.message, 'WIP on main');

  const fileCtx = {}; view.gitGraphPopulateTargetField(fileCtx, state, { kind: 'file', filePath: 'a/b.txt' });
  assert.equal(fileCtx.file.relativePath, 'a/b.txt');
  assert.equal(fileCtx.file.absolutePath, '/repo/a/b.txt');
  assert.equal(fileCtx.file.isHistoricalSingleCommit, true);

  const linkCtx = {}; view.gitGraphPopulateTargetField(linkCtx, state, { kind: 'link', el: fakeTargetElement({}, 'https://example.com/x') });
  assert.equal(linkCtx.link.url, 'https://example.com/x');

  const colCtx = {}; view.gitGraphPopulateTargetField(colCtx, state, { kind: 'column-header' });
  assert.ok(colCtx.columnHeader);
});

test('gitGraphOpenContextMenu wires ctx.onColumnVisibilityChange/onViewDiff/onViewFileAtRevision through to git-graph-menus.js', () => {
  const state = view.gitGraphState('proj-menu-ctx-1');
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  state.rows = [{ hash: 'c1', shortHash: 'c1', subject: 's' }];
  state.columns = { date: true, author: false, commit: true };
  const project = { id: 'proj-menu-ctx-1' };
  const body = fakeElement();

  let shownItems = null;
  global.showContextMenu = (items) => { shownItems = items; };
  global.gitGraphReadTargetAttrs = (el) => ({ kind: el.dataset.ggKind, hash: el.dataset.ggHash, refName: null, remote: null, refType: null, filePath: null });
  global.gitGraphShowContextMenu = (el, ctx) => {
    const items = ctx.columnHeader ? [{ id: 'date', checked: !!ctx.columnHeader.columnVisibility.date, onClick: () => ctx.onColumnVisibilityChange('date', !ctx.columnHeader.columnVisibility.date) }] : [];
    shownItems = items;
    return items;
  };
  try {
    const header = fakeTargetElement({ ggKind: 'column-header' });
    view.gitGraphOpenContextMenu(project, state, body, header, { x: 0, y: 0 });
    assert.ok(shownItems);
    assert.equal(shownItems[0].checked, true);
    shownItems[0].onClick();
    assert.equal(state.columns.date, false, 'the real onColumnVisibilityChange callback ran and flipped state');
  } finally {
    delete global.gitGraphReadTargetAttrs;
    delete global.gitGraphShowContextMenu;
    delete global.showContextMenu;
  }
});

test('gitGraphBuildFileCtx: a file in an Uncommitted-Changes details view is flagged as the working-tree side', () => {
  const state = {
    detailsData: { mode: 'single', kind: 'uncommitted', files: [{ path: 'x.txt', status: 'deleted' }] },
    repositories: [{ path: '/repo' }], selectedRepo: '/repo',
  };
  const fileCtx = view.gitGraphBuildFileCtx(state, 'x.txt');
  assert.equal(fileCtx.isWorkingTreeSide, true);
  assert.equal(fileCtx.existsOnDisk, false);
  assert.equal(fileCtx.isHistoricalSingleCommit, false);
});

test('gitGraphDispatchContextMenu (own fallback dispatcher) routes each data-gg-kind to the matching global builder name', () => {
  const seen = [];
  for (const builderName of Object.values(view.GG_MENU_BUILDERS)) {
    global[builderName] = (ctx) => { seen.push([builderName, ctx.marker]); return [{ label: 'x' }]; };
  }
  global.showContextMenu = () => {};

  const kinds = [
    ['commit', {}], ['uncommitted', {}], ['tag', {}], ['stash', {}],
    ['file', {}], ['column-header', {}], ['link', {}],
  ];
  for (const [kind] of kinds) {
    seen.length = 0;
    const el = fakeTargetElement({ ggKind: kind });
    const ok = view.gitGraphDispatchContextMenu(el, { marker: kind }, { x: 1, y: 2 });
    assert.equal(ok, true, `expected a builder for kind=${kind}`);
    assert.equal(seen[0][1], kind);
  }

  // The combined pill's dual hit-regions: a "branch" kind with refType 'remote'
  // must route to the remote-branch builder, never the local one.
  seen.length = 0;
  const remoteRegion = fakeTargetElement({ ggKind: 'branch', ggRefType: 'remote' });
  view.gitGraphDispatchContextMenu(remoteRegion, { marker: 'combined-remote-region' }, { x: 0, y: 0 });
  assert.equal(seen[0][0], view.GG_MENU_BUILDERS['remote-branch']);

  seen.length = 0;
  const localRegion = fakeTargetElement({ ggKind: 'branch' });
  view.gitGraphDispatchContextMenu(localRegion, { marker: 'local-region' }, { x: 0, y: 0 });
  assert.equal(seen[0][0], view.GG_MENU_BUILDERS.branch);

  for (const builderName of Object.values(view.GG_MENU_BUILDERS)) delete global[builderName];
  delete global.showContextMenu;
});

test('gitGraphDispatchContextMenu returns false for an element carrying no data-gg-kind, and never calls showContextMenu', () => {
  let called = false;
  global.showContextMenu = () => { called = true; };
  const plain = { closest() { return null; } };
  assert.equal(view.gitGraphDispatchContextMenu(plain, {}, { x: 0, y: 0 }), false);
  assert.equal(called, false);
  delete global.showContextMenu;
});
