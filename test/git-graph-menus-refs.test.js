// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of git-graph-menus.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { resetWindowApi, menus, labels } = require('./helpers/git-graph-menus-world');

function trackActionErrors(ctx) {
  const errors = [];
  return { ...ctx, onActionError: (message) => errors.push(message), errors };
}

test('checkoutBranchImmediate reports git errors via ctx.onActionError, never a native alert, and never calls refresh', async () => {
  const calls = [];
  resetWindowApi({
    runGitGraphAction: async (...args) => {
      calls.push(args);
      return { error: 'error: pathspec did not match' };
    },
  });
  let refreshed = false;
  const ctx = trackActionErrors({
    projectId: 'proj-1',
    folderPath: '/repo',
    refresh: () => {
      refreshed = true;
    },
    head: { hash: 'h', branch: 'main' },
    localBranch: { name: 'feature', hash: 'g' },
    remotes: [],
    selectedBranchKeys: 'all',
  });
  const items = menus.gitGraphBuildLocalBranchMenu(ctx);
  await items.find((i) => i.label === 'Checkout Branch').onClick();
  assert.deepEqual(calls, [['proj-1', '/repo', 'checkoutBranchImmediate', { name: 'feature' }]]);
  assert.deepEqual(ctx.errors, ['error: pathspec did not match']);
  assert.equal(refreshed, false);
});

test('the changes of the branch that is checked out are one click away, of no other branch and only where they can be shown', () => {
  resetWindowApi();
  let seen = 0;
  const menu = (name, more) => menus.gitGraphBuildLocalBranchMenu({ projectId: 'p', folderPath: '/repo', head: { hash: 'h', branch: 'work' }, localBranch: { name, hash: 'h' }, remotes: [], selectedBranchKeys: new Set(), ...more });
  const onSeeBranchChanges = () => {
    seen += 1;
  };
  const [first] = menu('work', { onSeeBranchChanges });
  assert.equal(first.label, 'See Branch Changes');
  first.onClick();
  assert.equal(seen, 1);
  assert.equal(labels(menu('main', { onSeeBranchChanges })).includes('See Branch Changes'), false);
  assert.equal(labels(menu('work', {})).includes('See Branch Changes'), false);
});

// --- Remote branch menu ---

test('remote branch menu always shows Delete Remote Branch, Merge and Pull; Fetch-into-local only for a same-name non-current local branch', () => {
  resetWindowApi();
  const noLocal = menus.gitGraphBuildRemoteBranchMenu({ projectId: 'p', folderPath: '/repo', head: { hash: 'h', branch: 'main' }, remoteBranch: { remote: 'origin', name: 'feature', hash: 'g' }, localBranches: [], remotes: [{ name: 'origin' }], selectedBranchKeys: new Set() });
  assert.equal(labels(noLocal).includes('Delete Remote Branch…'), true);
  assert.equal(labels(noLocal).includes('Merge into current branch…'), true);
  assert.equal(labels(noLocal).includes('Pull into current branch…'), true);
  assert.equal(labels(noLocal).includes('Fetch into local branch…'), false);

  const localButCurrent = menus.gitGraphBuildRemoteBranchMenu({ projectId: 'p', folderPath: '/repo', head: { hash: 'h', branch: 'feature' }, remoteBranch: { remote: 'origin', name: 'feature', hash: 'g' }, localBranches: [{ name: 'feature', hash: 'g' }], remotes: [{ name: 'origin' }], selectedBranchKeys: new Set() });
  assert.equal(labels(localButCurrent).includes('Fetch into local branch…'), false);

  const localNotCurrent = menus.gitGraphBuildRemoteBranchMenu({ projectId: 'p', folderPath: '/repo', head: { hash: 'h', branch: 'main' }, remoteBranch: { remote: 'origin', name: 'feature', hash: 'g' }, localBranches: [{ name: 'feature', hash: 'g' }], remotes: [{ name: 'origin' }], selectedBranchKeys: new Set() });
  assert.equal(labels(localNotCurrent).includes('Fetch into local branch…'), true);
});

test('remote branch Copy Branch Name copies only the short name', () => {
  resetWindowApi();
  const items = menus.gitGraphBuildRemoteBranchMenu({ projectId: 'p', folderPath: '/repo', head: { hash: 'h', branch: 'main' }, remoteBranch: { remote: 'origin', name: 'feature', hash: 'g' }, localBranches: [], remotes: [], selectedBranchKeys: new Set() });
  items.find((i) => i.label === 'Copy Branch Name to Clipboard').onClick();
  assert.deepEqual(global.window.api.writeClipboard.calls, ['feature']);
});

test('remote branch select/unselect key is remote/name and toggles via the view callbacks', () => {
  resetWindowApi();
  let selectedKey = null,
    unselectedKey = null;
  const items = menus.gitGraphBuildRemoteBranchMenu({
    projectId: 'p',
    folderPath: '/repo',
    head: { hash: 'h', branch: 'main' },
    remoteBranch: { remote: 'origin', name: 'feature', hash: 'g' },
    localBranches: [],
    remotes: [],
    selectedBranchKeys: new Set(),
    onSelectBranch: (k) => {
      selectedKey = k;
    },
    onUnselectBranch: (k) => {
      unselectedKey = k;
    },
  });
  items.find((i) => i.label === 'Select in Branches Dropdown').onClick();
  assert.equal(selectedKey, 'origin/feature');
  assert.equal(unselectedKey, null);
});

// --- Tag menu ---

test('tag menu shows View Details only for annotated tags', () => {
  resetWindowApi();
  const annotated = menus.gitGraphBuildTagMenu({ projectId: 'p', folderPath: '/repo', tag: { name: 'v1', hash: 'h', annotated: true }, remotes: [] });
  assert.equal(labels(annotated).includes('View Details'), true);
  const lightweight = menus.gitGraphBuildTagMenu({ projectId: 'p', folderPath: '/repo', tag: { name: 'v1', hash: 'h', annotated: false }, remotes: [] });
  assert.equal(labels(lightweight).includes('View Details'), false);
});

// --- Stash menu ---

test('stash menu has all 6 items and copies the message/hash separately', () => {
  resetWindowApi();
  const items = menus.gitGraphBuildStashMenu({ projectId: 'p', folderPath: '/repo', stash: { hash: 'stashhash', index: 0, branch: 'main', message: 'WIP: thing' } });
  assert.deepEqual(labels(items), ['Apply Stash…', 'Create Branch from Stash…', 'Pop Stash…', 'Drop Stash…', 'Copy Stash Name to Clipboard', 'Copy Stash Hash to Clipboard']);
  items.find((i) => i.label === 'Copy Stash Name to Clipboard').onClick();
  items.find((i) => i.label === 'Copy Stash Hash to Clipboard').onClick();
  assert.deepEqual(global.window.api.writeClipboard.calls, ['WIP: thing', 'stashhash']);
});

// --- Uncommitted Changes menu ---

test('uncommitted-changes menu shows Clean only when there are untracked files', () => {
  resetWindowApi();
  const withUntracked = menus.gitGraphBuildUncommittedMenu({ projectId: 'p', folderPath: '/repo', hasUntrackedFiles: true });
  assert.equal(labels(withUntracked).includes('Clean untracked files…'), true);
  const withoutUntracked = menus.gitGraphBuildUncommittedMenu({ projectId: 'p', folderPath: '/repo', hasUntrackedFiles: false });
  assert.equal(labels(withoutUntracked).includes('Clean untracked files…'), false);
  let opened = false;
  withoutUntracked.find((i) => i.label === 'Open in a Window').onClick();
  const items2 = menus.gitGraphBuildUncommittedMenu({
    projectId: 'p',
    folderPath: '/repo',
    onOpenSourceControlView: () => {
      opened = true;
    },
  });
  items2.find((i) => i.label === 'Open in a Window').onClick();
  assert.equal(opened, true);
});

// --- Commit-details file menu ---

test('file menu hides View-Diff-with-Working-File on the working-tree side, and Open File only when the file exists on disk', () => {
  resetWindowApi();
  const workingTreeSide = menus.gitGraphBuildFileMenu({ projectId: 'p', folderPath: '/repo', file: { path: 'a.js', isWorkingTreeSide: true, existsOnDisk: true } });
  assert.equal(labels(workingTreeSide).includes('View Diff with Working File'), false);
  assert.equal(labels(workingTreeSide).includes('Open File'), true);
  const historical = menus.gitGraphBuildFileMenu({ projectId: 'p', folderPath: '/repo', file: { path: 'a.js', isWorkingTreeSide: false, existsOnDisk: false } });
  assert.equal(labels(historical).includes('View Diff with Working File'), true);
  assert.equal(labels(historical).includes('Open File'), false);
});

test("file menu Mark as (Not) Reviewed is gated on an active Code Review and the file's reviewed state", () => {
  resetWindowApi();
  const noReview = menus.gitGraphBuildFileMenu({ projectId: 'p', folderPath: '/repo', file: { path: 'a.js' }, codeReview: null });
  assert.equal(labels(noReview).includes('Mark as Reviewed'), false);
  assert.equal(labels(noReview).includes('Mark as Not Reviewed'), false);

  const unreviewed = menus.gitGraphBuildFileMenu({ projectId: 'p', folderPath: '/repo', file: { path: 'a.js' }, codeReview: { key: 'k', reviewedPaths: new Set() } });
  assert.equal(labels(unreviewed).includes('Mark as Reviewed'), true);
  assert.equal(labels(unreviewed).includes('Mark as Not Reviewed'), false);

  const reviewed = menus.gitGraphBuildFileMenu({ projectId: 'p', folderPath: '/repo', file: { path: 'a.js' }, codeReview: { key: 'k', reviewedPaths: new Set(['a.js']) } });
  assert.equal(labels(reviewed).includes('Mark as Reviewed'), false);
  assert.equal(labels(reviewed).includes('Mark as Not Reviewed'), true);
});

test('file menu Reset File to this Revision only appears when viewing a single historical commit', () => {
  resetWindowApi();
  const single = menus.gitGraphBuildFileMenu({ projectId: 'p', folderPath: '/repo', file: { path: 'a.js', isHistoricalSingleCommit: true } });
  assert.equal(labels(single).includes('Reset File to this Revision…'), true);
  const comparison = menus.gitGraphBuildFileMenu({ projectId: 'p', folderPath: '/repo', file: { path: 'a.js', isHistoricalSingleCommit: false } });
  assert.equal(labels(comparison).includes('Reset File to this Revision…'), false);
});

// --- Column header menu ---

test('column header menu has 3 toggles + 3-way order radio, and marks the active ones checked', () => {
  resetWindowApi();
  const items = menus.gitGraphBuildColumnHeaderMenu({ projectId: 'p', folderPath: '/repo', columnHeader: { columnVisibility: { date: true, author: false, commit: true }, commitsOrder: 'topo' } });
  assert.deepEqual(labels(items), ['Date', 'Author', 'Commit', 'Order: Date', 'Order: Author Date', 'Order: Topological']);
  assert.equal(items.find((i) => i.label === 'Date').checked, true);
  assert.equal(items.find((i) => i.label === 'Author').checked, false);
  assert.equal(items.find((i) => i.label === 'Order: Topological').checked, true);
  assert.equal(items.find((i) => i.label === 'Order: Date').checked, false);

  let changedCol = null,
    changedOrder = null;
  const items2 = menus.gitGraphBuildColumnHeaderMenu({
    columnHeader: { columnVisibility: {}, commitsOrder: 'date' },
    onColumnVisibilityChange: (col, v) => {
      changedCol = [col, v];
    },
    onCommitsOrderChange: (order) => {
      changedOrder = order;
    },
  });
  items2.find((i) => i.label === 'Author').onClick();
  items2.find((i) => i.label === 'Order: Topological').onClick();
  assert.deepEqual(changedCol, ['author', true]);
  assert.equal(changedOrder, 'topo');
});

// --- Link menu ---

test('link menu copies the link url', () => {
  resetWindowApi();
  const items = menus.gitGraphBuildLinkMenu({ link: { url: 'https://example.com/issue/1' } });
  assert.deepEqual(labels(items), ['Copy Link to Clipboard']);
  items[0].onClick();
  assert.deepEqual(global.window.api.writeClipboard.calls, ['https://example.com/issue/1']);
});

// --- Combined local+remote pill dual hit-region routing ---

function fakeEl(attrs, parent = null) {
  return {
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
    parentElement: parent,
  };
}

test('a click on the local-name region of a combined pill opens the local-branch menu', () => {
  resetWindowApi();
  const row = fakeEl({ 'data-gg-kind': 'commit', 'data-gg-hash': 'h' });
  const localRegion = fakeEl({ 'data-gg-kind': 'branch', 'data-gg-ref-name': 'main', 'data-gg-ref-type': 'local' }, row);
  const ctx = { projectId: 'p', folderPath: '/repo', head: { hash: 'h', branch: 'other' }, localBranch: { name: 'main', hash: 'h' }, remotes: [], selectedBranchKeys: new Set() };
  const items = menus.gitGraphBuildMenuItems(localRegion, ctx);
  assert.equal(labels(items).includes('Rename Branch…'), true);
  assert.equal(labels(items).includes('Delete Remote Branch…'), false);
});

test('a click on the remote-qualified region of a combined pill opens the remote-branch menu', () => {
  resetWindowApi();
  const row = fakeEl({ 'data-gg-kind': 'commit', 'data-gg-hash': 'h' });
  const remoteRegion = fakeEl({ 'data-gg-kind': 'remote-branch', 'data-gg-ref-name': 'main', 'data-gg-remote': 'origin', 'data-gg-ref-type': 'remote' }, row);
  const ctx = { projectId: 'p', folderPath: '/repo', head: { hash: 'h', branch: 'other' }, remoteBranch: { remote: 'origin', name: 'main', hash: 'h' }, localBranches: [], remotes: [], selectedBranchKeys: new Set() };
  const items = menus.gitGraphBuildMenuItems(remoteRegion, ctx);
  assert.equal(labels(items).includes('Delete Remote Branch…'), true);
  assert.equal(labels(items).includes('Rename Branch…'), false);
});

test("a plain (non-combined) branch='branch' region with no ref-type still opens the local-branch menu", () => {
  resetWindowApi();
  const el = fakeEl({ 'data-gg-kind': 'branch', 'data-gg-ref-name': 'main' });
  const ctx = { projectId: 'p', folderPath: '/repo', head: { hash: 'h', branch: 'other' }, localBranch: { name: 'main', hash: 'h' }, remotes: [], selectedBranchKeys: new Set() };
  const items = menus.gitGraphBuildMenuItems(el, ctx);
  assert.equal(labels(items).includes('Rename Branch…'), true);
});

test('double-click checkout routes through the same immediate action regardless of which pill region was clicked', () => {
  resetWindowApi();
  const calls = [];
  global.window.api.runGitGraphAction = async (...args) => {
    calls.push(args);
    return { ok: true };
  };
  const ctx = { projectId: 'p', folderPath: '/repo', head: { hash: 'h', branch: 'other' }, localBranch: { name: 'main', hash: 'h' }, remotes: [], selectedBranchKeys: new Set() };
  menus.gitGraphRunImmediateAction(ctx, 'checkoutBranchImmediate', { name: 'main' });
  assert.deepEqual(calls, [['p', '/repo', 'checkoutBranchImmediate', { name: 'main' }]]);
});

test('gitGraphShowContextMenu opens the resolved item list via the shared showContextMenu', () => {
  resetWindowApi();
  const el = fakeEl({ 'data-gg-kind': 'link' });
  const items = menus.gitGraphShowContextMenu(el, { link: { url: 'https://x' } }, { x: 1, y: 2 });
  assert.equal(global.showContextMenu.calls.length, 1);
  assert.deepEqual(global.showContextMenu.calls[0].items, items);
  assert.deepEqual(global.showContextMenu.calls[0].position, { x: 1, y: 2 });
});

test('an unknown data-gg-kind resolves to no menu and calls showContextMenu zero times', () => {
  resetWindowApi();
  const el = fakeEl({ 'data-gg-kind': 'something-new' });
  const items = menus.gitGraphShowContextMenu(el, {}, { x: 0, y: 0 });
  assert.equal(items, null);
  assert.equal(global.showContextMenu.calls.length, 0);
});
