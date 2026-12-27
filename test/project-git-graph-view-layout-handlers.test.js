// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of project-git-graph-view-layout.test.js.

const { fakeElement } = require('./helpers/git-graph-view-rig');
const { view, fakeTargetElement } = require('./helpers/project-git-graph-view-layout-world');
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('gitGraphHandleDoubleClick on a commit opens the same in-app Checkout Commit… confirmation the menu uses, never an unconfirmed action', () => {
  const calls = [];
  global.gitGraphShowCheckoutCommitDialog = (params) => {
    calls.push(params);
    return Promise.resolve({ ok: true });
  };
  try {
    const project = { id: 'p1' };
    const state = view.gitGraphState('proj-dblclick-commit');
    state.rows = [{ hash: 'c0ffee', shortHash: 'c0ffee' }];
    const body = fakeElement();
    const el = fakeTargetElement({ ggKind: 'commit', ggHash: 'c0ffee' });
    const action = view.gitGraphHandleDoubleClick({ project, state, body }, el, { projectId: 'p1', repoPath: '/repo' });
    assert.equal(action, 'checkoutCommit');
    assert.equal(calls[0].projectId, 'p1');
    assert.equal(calls[0].folderPath, '/repo');
    assert.equal(calls[0].commitHash, 'c0ffee');
  } finally {
    delete global.gitGraphShowCheckoutCommitDialog;
  }
});

test('gitGraphHandleDoubleClick checks out a local branch immediately (no confirmation needed), never a remote-branch region', () => {
  const calls = [];
  global.gitGraphRunImmediateAction = (ctx, actionId, params) => {
    calls.push([ctx.projectId, ctx.folderPath, actionId, params]);
    return Promise.resolve({ ok: true });
  };
  try {
    const project = { id: 'p1' };
    const state = view.gitGraphState('proj-dblclick-branch');
    const body = fakeElement();
    const local = fakeTargetElement({ ggKind: 'branch', ggRefName: 'feature-x' });
    assert.equal(view.gitGraphHandleDoubleClick({ project, state, body }, local, { projectId: 'p1', repoPath: '/repo' }), 'checkoutBranchImmediate');
    assert.deepEqual(calls[0], ['p1', '/repo', 'checkoutBranchImmediate', { name: 'feature-x' }]);

    calls.length = 0;
    const remote = fakeTargetElement({ ggKind: 'remote-branch', ggRefName: 'feature-x', ggRemote: 'origin' });
    assert.equal(view.gitGraphHandleDoubleClick({ project, state, body }, remote, { projectId: 'p1', repoPath: '/repo' }), null);
    assert.equal(calls.length, 0);
  } finally {
    delete global.gitGraphRunImmediateAction;
  }
});

test('gitGraphHandleDoubleClick on the remote half of a combined pill checks out the matching local branch', () => {
  const calls = [];
  global.gitGraphRunImmediateAction = (ctx, actionId, params) => {
    calls.push([ctx.projectId, ctx.folderPath, actionId, params]);
    return Promise.resolve({ ok: true });
  };
  try {
    const project = { id: 'p1' };
    const state = view.gitGraphState('proj-dblclick-combined');
    const body = fakeElement();
    const remote = fakeTargetElement({ ggKind: 'remote-branch', ggRefName: 'feature-x', ggRemote: 'origin' });
    const ctx = { projectId: 'p1', repoPath: '/repo', localBranchNames: new Set(['feature-x']) };
    assert.equal(view.gitGraphHandleDoubleClick({ project, state, body }, remote, ctx), 'checkoutBranchImmediate');
    assert.deepEqual(calls[0], ['p1', '/repo', 'checkoutBranchImmediate', { name: 'feature-x' }]);

    // A bare remote pill with no matching local branch still does nothing.
    calls.length = 0;
    const bareRemote = fakeTargetElement({ ggKind: 'remote-branch', ggRefName: 'no-local', ggRemote: 'origin' });
    assert.equal(view.gitGraphHandleDoubleClick({ project, state, body }, bareRemote, ctx), null);
    assert.equal(calls.length, 0);
  } finally {
    delete global.gitGraphRunImmediateAction;
  }
});

test('gitGraphComputeChildren maps a parent hash to every commit that names it as a parent, including octopus merges', () => {
  const commits = [
    { hash: 'merge', parents: ['a', 'b', 'c'] },
    { hash: 'a', parents: ['root'] },
    { hash: 'b', parents: ['root'] },
    { hash: 'c', parents: ['root'] },
  ];
  const map = view.gitGraphComputeChildren(commits);
  assert.deepEqual(
    map
      .get('root')
      .map((c) => c.hash)
      .sort(),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    map.get('a').map((c) => c.hash),
    ['merge'],
  );
  assert.equal(map.has('merge'), false);
});

test('gitGraphAllBranchKeys / gitGraphDefaultRemoteName / gitGraphRemoteBranchesByLocalName', () => {
  const refs = {
    heads: [
      { name: 'main', hash: 'h1', isHead: true },
      { name: 'dev', hash: 'h2', isHead: false },
    ],
    remotes: [
      { remote: 'origin', name: 'main', hash: 'h1' },
      { remote: 'upstream', name: 'main', hash: 'h1' },
    ],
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

  const commitCtx = {};
  view.gitGraphPopulateTargetField(commitCtx, state, { kind: 'commit', hash: 'c1' });
  assert.equal(commitCtx.commit.subject, 'Do a thing');
  assert.equal(commitCtx.commit.children.length, 0); // c1 has no children in this fixture

  const localCtx = {};
  view.gitGraphPopulateTargetField(localCtx, state, { kind: 'branch', refType: 'local', refName: 'main', hash: 'h' });
  assert.deepEqual(localCtx.localBranch, { name: 'main', hash: 'h' });
  assert.equal(localCtx.remoteBranch, undefined);

  // The combined pill's *remote* hit-region (data-gg-kind="branch" data-gg-ref-type="remote") must
  // populate remoteBranch, not localBranch — this is the dual-hit-region contract.
  const combinedRemoteCtx = {};
  view.gitGraphPopulateTargetField(combinedRemoteCtx, state, { kind: 'branch', refType: 'remote', refName: 'main', remote: 'origin', hash: 'h' });
  assert.deepEqual(combinedRemoteCtx.remoteBranch, { remote: 'origin', name: 'main', hash: 'h' });
  assert.equal(combinedRemoteCtx.localBranch, undefined);

  const tagCtx = {};
  view.gitGraphPopulateTargetField(tagCtx, state, { kind: 'tag', refName: 'v1', hash: 'c1' });
  assert.equal(tagCtx.tag.name, 'v1');
  assert.equal(tagCtx.tag.annotated, true);

  const stashCtx = {};
  view.gitGraphPopulateTargetField(stashCtx, state, { kind: 'stash', hash: 's1' });
  assert.equal(stashCtx.stash.message, 'WIP on main');

  const fileCtx = {};
  view.gitGraphPopulateTargetField(fileCtx, state, { kind: 'file', filePath: 'a/b.txt' });
  assert.equal(fileCtx.file.relativePath, 'a/b.txt');
  assert.equal(fileCtx.file.absolutePath, '/repo/a/b.txt');
  assert.equal(fileCtx.file.isHistoricalSingleCommit, true);

  const linkCtx = {};
  view.gitGraphPopulateTargetField(linkCtx, state, { kind: 'link', el: fakeTargetElement({}, 'https://example.com/x') });
  assert.equal(linkCtx.link.url, 'https://example.com/x');

  const colCtx = {};
  view.gitGraphPopulateTargetField(colCtx, state, { kind: 'column-header' });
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
  global.showContextMenu = (items) => {
    shownItems = items;
  };
  global.gitGraphReadTargetAttrs = (el) => ({ kind: el.dataset.ggKind, hash: el.dataset.ggHash, refName: null, remote: null, refType: null, filePath: null });
  global.gitGraphShowContextMenu = (el, ctx) => {
    const items = ctx.columnHeader ? [{ id: 'date', checked: !!ctx.columnHeader.columnVisibility.date, onClick: () => ctx.onColumnVisibilityChange('date', !ctx.columnHeader.columnVisibility.date) }] : [];
    shownItems = items;
    return items;
  };
  try {
    const header = fakeTargetElement({ ggKind: 'column-header' });
    view.gitGraphOpenContextMenu({ project, state, body }, header, { x: 0, y: 0 });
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
    repositories: [{ path: '/repo' }],
    selectedRepo: '/repo',
  };
  const fileCtx = view.gitGraphBuildFileCtx(state, 'x.txt');
  assert.equal(fileCtx.isWorkingTreeSide, true);
  assert.equal(fileCtx.existsOnDisk, false);
  assert.equal(fileCtx.isHistoricalSingleCommit, false);
});

test('gitGraphDispatchContextMenu (own fallback dispatcher) routes each data-gg-kind to the matching global builder name', () => {
  const seen = [];
  for (const builderName of Object.values(view.GG_MENU_BUILDERS)) {
    global[builderName] = (ctx) => {
      seen.push([builderName, ctx.marker]);
      return [{ label: 'x' }];
    };
  }
  global.showContextMenu = () => {};

  const kinds = [
    ['commit', {}],
    ['uncommitted', {}],
    ['tag', {}],
    ['stash', {}],
    ['file', {}],
    ['column-header', {}],
    ['link', {}],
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
  global.showContextMenu = () => {
    called = true;
  };
  const plain = {
    closest() {
      return null;
    },
  };
  assert.equal(view.gitGraphDispatchContextMenu(plain, {}, { x: 0, y: 0 }), false);
  assert.equal(called, false);
  delete global.showContextMenu;
});
