// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab: layout, find, Escape, a stale cache, arrow keys, double clicks and context menus.
const { fakeElement } = require('./helpers/git-graph-view-rig');
const { view, fakeTargetElement } = require('./helpers/project-git-graph-view-layout-world');
const { test } = require('node:test');
const assert = require('node:assert/strict');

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
    closeDialog: () => {
      order.push('dialog');
      return true;
    },
    closeMenu: () => {
      order.push('menu');
      return true;
    },
    closeDetails: () => {
      order.push('details');
      return true;
    },
  });
  assert.deepEqual(order, ['dialog']);

  order.length = 0;
  const result = view.gitGraphHandleEscapePriority({
    closeDialog: () => false,
    closeMenu: () => {
      order.push('menu');
      return true;
    },
    closeDetails: () => {
      order.push('details');
      return true;
    },
  });
  assert.deepEqual(order, ['menu']);
  assert.equal(result, 'menu');

  order.length = 0;
  view.gitGraphHandleEscapePriority({
    closeDialog: () => false,
    closeMenu: () => false,
    closeDetails: () => {
      order.push('details');
      return true;
    },
  });
  assert.deepEqual(order, ['details']);

  order.length = 0;
  const findResult = view.gitGraphHandleEscapePriority({
    closeDialog: () => false,
    closeMenu: () => false,
    closeDetails: () => false,
    closeFind: () => {
      order.push('find');
      return true;
    },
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
  global.projectTab = () => 'git';
  global.projectGitView = () => 'history';
  global.pathBasename = (p) =>
    String(p || '')
      .split('/')
      .filter(Boolean)
      .pop() || '';
  global.window = {
    api: {
      getProjectGitInfo: (id) => {
        calls.push(id);
        const repos = [{ path: '/repo-a', git: true }, ...project.folders.map((f) => ({ path: f.path, git: true }))];
        return Promise.resolve({ ok: true, repositories: repos });
      },
    },
  };

  // First render populates the cache with just the root repo.
  view.renderProjectGitGraphTab(project, body);
  await new Promise((resolve) => setImmediate(resolve));
  const state = view.gitGraphState(project.id);
  assert.deepEqual(
    state.repositories.map((r) => r.path),
    ['/repo-a'],
  );
  assert.equal(calls.length, 1);

  // A folder gets attached elsewhere (e.g. from the Settings tab) while this
  // tab isn't the one being painted — project.folders changes, nothing else
  // tells this tab about it.
  project.folders = [{ path: '/repo-b' }];
  state.rows = [{ hash: 'kept' }]; // stands in for an already-loaded graph that must survive the refresh
  view.renderProjectGitGraphTab(project, body);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(state.repositories.map((r) => r.path).sort(), ['/repo-a', '/repo-b']);
  assert.equal(calls.length, 2);
  assert.deepEqual(state.rows, [{ hash: 'kept' }], 'the already-loaded graph for the still-selected repo is not thrown away');
});

// === Commit Details arrow-key navigation ===

test("gitGraphSameBranchNeighbor follows the row's own same-lane edge for a parent, and the earlier row pointing back at it for a child", () => {
  const state = {
    rows: [{ hash: 'c3' }, { hash: 'c2' }, { hash: 'c1' }],
    layout: [{ edges: [{ parentHash: 'c2', style: 'same-lane' }] }, { edges: [{ parentHash: 'c1', style: 'same-lane' }] }, { edges: [] }],
  };
  assert.equal(view.gitGraphSameBranchNeighbor(state, 'c3', 1), 'c2', 'Down from c3 reaches its parent c2');
  assert.equal(view.gitGraphSameBranchNeighbor(state, 'c1', -1), 'c2', 'Up from c1 reaches its child c2');
  assert.equal(view.gitGraphSameBranchNeighbor(state, 'c1', 1), null, 'the root commit has no parent to follow');
});

test('gitGraphAlternateBranchNeighbor follows a branch-out/merge-in edge instead of the same-lane one', () => {
  const state = {
    rows: [{ hash: 'merge' }, { hash: 'main1' }, { hash: 'feat1' }, { hash: 'base' }],
    layout: [
      {
        edges: [
          { parentHash: 'main1', style: 'same-lane' },
          { parentHash: 'feat1', style: 'branch-out' },
        ],
      },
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
  state.rows = [
    { hash: 'a', parents: ['b'] },
    { hash: 'b', parents: ['c'] },
    { hash: 'c', parents: [] },
  ];
  state.layout = [{ edges: [{ parentHash: 'b', style: 'same-lane' }] }, { edges: [{ parentHash: 'c', style: 'same-lane' }] }, { edges: [] }];
  state.selectedHash = 'b';
  const project = { id: 'proj-nav-1' };
  const body = fakeElement();
  global.window = { api: { getGitGraphCommitDetail: () => Promise.resolve({ ok: true, commit: {}, files: [] }) } };

  view.gitGraphMoveDetailsFocus({ project, state, body }, 1, 'sameBranch');
  assert.equal(state.selectedHash, 'c');
  view.gitGraphMoveDetailsFocus({ project, state, body }, -1, 'sameBranch');
  assert.equal(state.selectedHash, 'b');
  view.gitGraphMoveDetailsFocus({ project, state, body }, 1, 'sameBranch');
  view.gitGraphMoveDetailsFocus({ project, state, body }, 1, 'sameBranch');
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
  global.document = {
    addEventListener: (type, fn) => {
      if (type === 'keydown') global.document._handler = fn;
    },
    removeEventListener() {},
    getElementById: () => null,
  };
  global.selectedProject = () => project;
  global.projectTab = () => 'git';
  global.projectGitView = () => 'history';

  view.gitGraphBindKeyboard(project, state, body);
  global.document._handler({ key: 'Escape', target: {}, preventDefault() {} });
  assert.equal(state.findOpen, false);
});

test('the keydown handler never fires once the tab is no longer the active one', () => {
  const state = view.gitGraphState('proj-inactive-1');
  state.findOpen = true;
  const project = { id: 'proj-inactive-1' };
  const body = fakeElement();
  global.document = {
    addEventListener: (type, fn) => {
      if (type === 'keydown') global.document._handler = fn;
    },
    removeEventListener() {},
    getElementById: () => null,
  };
  global.selectedProject = () => project;
  global.projectTab = () => 'files'; // the project view moved to a different tab; #ws-body was never removed from the DOM
  view.gitGraphBindKeyboard(project, state, body);
  global.document._handler({ key: 'Escape', target: {}, preventDefault() {} });
  assert.equal(state.findOpen, true, 'a handler bound while this tab was active must still no-op once the tab changes');
});

test("Ctrl/Cmd+ArrowDown is left alone (never preventDefault-ed) so the app's own session-switch shortcut still fires", () => {
  const state = view.gitGraphState('proj-modarrow-1');
  state.rows = [{ hash: 'a' }, { hash: 'b' }];
  state.selectedHash = 'a';
  state.detailsData = { mode: 'single', hash: 'a' };
  const project = { id: 'proj-modarrow-1' };
  const body = fakeElement();
  global.document = {
    addEventListener: (type, fn) => {
      if (type === 'keydown') global.document._handler = fn;
    },
    removeEventListener() {},
    getElementById: () => null,
  };
  global.selectedProject = () => project;
  global.projectTab = () => 'git';
  global.projectGitView = () => 'history';
  global.window = { api: {} };
  view.gitGraphBindKeyboard(project, state, body);
  let prevented = false;
  global.document._handler({
    key: 'ArrowDown',
    metaKey: true,
    target: {},
    preventDefault() {
      prevented = true;
    },
  });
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
