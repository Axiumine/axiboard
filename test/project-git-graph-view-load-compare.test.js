// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of project-git-graph-view-load.test.js.

const { fakeElement } = require('./helpers/git-graph-view-rig');
const { view, capturePopups, compareModule } = require('./helpers/project-git-graph-view-load-world');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { gitGraphRowHtml, gitGraphHeaderHtml, gitGraphControlBarHtml } = require('../testing/git-graph/markup.tsx');
const { realBody } = require('../testing/git-graph/dom');
// The markup is drawn with a window, and its icons are parsed with a document.
realBody();

test('the right-click menu ticks a commit for compare, then compares another with it in the popup, the older first', () => {
  const state = view.gitGraphState('proj-cmp-menu');
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  state.rows = [
    { hash: 'newer', shortHash: 'newer12', subject: 'B', parents: ['older'] },
    { hash: 'older', shortHash: 'older12', subject: 'A', parents: [] },
  ];
  const project = { id: 'proj-cmp-menu' };
  const body = fakeElement();
  const repo = { path: '/repo' };
  const capture = capturePopups();
  try {
    assert.equal(view.gitGraphBuildMenuCtx({ project, state, body }, repo, null).compareBase, null);
    view.gitGraphBuildMenuCtx({ project, state, body }, repo, null).onSelectForCompare('newer');
    assert.ok(state.checkedHashes.has('newer'), 'Select for Compare ticks the commit');
    assert.equal(state.selecting, true, 'and turns the selection on, so the tick shows');
    assert.equal(view.gitGraphBuildMenuCtx({ project, state, body }, repo, null).isChecked('newer'), true);
    assert.equal(state.detailsData, null, 'ticking does not open the details');
    assert.deepEqual(view.gitGraphBuildMenuCtx({ project, state, body }, repo, null).compareBase, { hash: 'newer', label: 'newer12' });

    view.gitGraphBuildMenuCtx({ project, state, body }, repo, null).onCompare('older');
    assert.deepEqual(capture.popups[0].hashes, ['older', 'newer']);
    assert.deepEqual(capture.popups[0].subjects, ['A', 'B']);
    assert.equal(state.detailsData, null, 'no record opens in the History');

    // Select for Compare again unticks it.
    view.gitGraphBuildMenuCtx({ project, state, body }, repo, null).onSelectForCompare('newer');
    assert.equal(state.checkedHashes.has('newer'), false);
  } finally {
    capture.restore();
  }
});

test('Compare with an open record from its right-click menu: the record closes, the comparison opens', () => {
  const state = view.gitGraphState('proj-cmp-open-record');
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  state.rows = [
    { hash: 'c', shortHash: 'ccc', subject: 'C' },
    { hash: 'b', shortHash: 'bbb', subject: 'B' },
    { hash: 'a', shortHash: 'aaa', subject: 'A' },
  ];
  state.checkedHashes = new Set();
  state.selectedHash = 'a';
  state.detailsData = { mode: 'single', hash: 'a', files: [] };
  const capture = capturePopups();
  try {
    const ctx = view.gitGraphBuildMenuCtx({ project: { id: 'proj-cmp-open-record' }, state, body: fakeElement() }, { path: '/repo' }, null);
    assert.deepEqual(ctx.compareBase, { hash: 'a', label: 'aaa' });
    ctx.onCompare('c');
    assert.equal(state.detailsData, null);
    assert.equal(state.selectedHash, null);
    assert.deepEqual(capture.popups[0].hashes, ['a', 'c']);
    // The same commit: nothing to compare.
    state.selectedHash = 'b';
    assert.equal(view.gitGraphCompareWithSelected({ id: 'proj-cmp-open-record' }, state, fakeElement(), 'b'), false);
  } finally {
    capture.restore();
  }
});

test("painting the History again keeps the inline panel's files scrolled where they were, for the same record only", () => {
  const state = view.gitGraphState('proj-inline-scroll');
  state.detailsData = { mode: 'single', hash: 'abc' };
  const list = { scrollTop: 240 };
  const text = { scrollTop: 0 };
  const parts = new Map([
    ['.gg-file-tree', list],
    ['.gg-details-text', text],
  ]);
  const panel = { querySelector: (sel) => parts.get(sel) ?? null };
  const body = { querySelector: (sel) => (sel === '#gg-details-inline' ? panel : null) };
  const saved = view.gitGraphInlineScrolls(body, state);
  list.scrollTop = 0; // a fresh panel starts at the top
  view.gitGraphRestoreInlineScrolls(body, state, saved);
  assert.equal(list.scrollTop, 240);
  list.scrollTop = 0;
  state.detailsData = { mode: 'single', hash: 'other' };
  view.gitGraphRestoreInlineScrolls(body, state, saved);
  assert.equal(list.scrollTop, 0, 'another record starts at the top');
});

test('with two or more commits ticked there is no single base: Compare with follows the open record only', () => {
  const state = view.gitGraphState('proj-cmp-base');
  state.rows = [
    { hash: 'c', shortHash: 'ccc' },
    { hash: 'b', shortHash: 'bbb' },
    { hash: 'a', shortHash: 'aaa' },
  ];
  state.checkedHashes = new Set(['a', 'b']);
  state.selectedHash = null;
  assert.equal(view.gitGraphCompareBase(state), null);
  state.selectedHash = 'c';
  assert.deepEqual(view.gitGraphCompareBase(state), { hash: 'c', label: 'ccc' });
  state.selectedHash = '#uncommitted';
  assert.deepEqual(view.gitGraphCompareBase(state), { hash: '#uncommitted', label: 'Uncommitted Changes' });
});

test('every row starts with its checkbox, ticked when the commit is, before the graph', () => {
  const state = view.gitGraphState('proj-cmp-rows');
  state.checkedHashes = new Set(['b2']);
  const showCols = { date: false, author: false, commit: false };
  const ticked = gitGraphRowHtml({ row: { hash: 'b2', kind: 'commit', subject: 's', refs: { heads: [], remotes: [], tags: [] } }, layoutEntry: {}, state, showCols, index: 0 });
  const plain = gitGraphRowHtml({ row: { hash: 'a1', kind: 'commit', subject: 's', refs: { heads: [], remotes: [], tags: [] } }, layoutEntry: {}, state, showCols, index: 1 });
  assert.ok(ticked.indexOf('gg-cell-select') < ticked.indexOf('gg-cell-graph'));
  assert.match(ticked, /class="gg-select-box"[^>]*checked/);
  assert.match(ticked, /gg-row-checked/);
  assert.doesNotMatch(plain, /checked/);
  assert.match(gitGraphHeaderHtml(state), /<div class="gg-th gg-th-select" data-col="select"><\/div><div class="gg-th" data-col="graph"/);
});

test('a click in the first column ticks the row without opening it; elsewhere it opens', () => {
  const inCell = { closest: (sel) => (sel === '.gg-cell-select' ? {} : null) };
  const outside = { closest: () => null };
  assert.equal(view.gitGraphInSelectCell(inCell), true);
  assert.equal(view.gitGraphInSelectCell(outside), false);
  assert.equal(view.gitGraphInSelectCell(null), false);
});

test('the toolbar ends with a "•••" for the selection, and Compare once two are ticked', () => {
  const state = view.gitGraphState('proj-cmp-toolbar');
  state.rows = [{ hash: 'c' }, { hash: 'b' }, { hash: 'a' }];
  state.checkedHashes = new Set();
  let html = gitGraphControlBarHtml({ id: 'proj-cmp-toolbar' }, state);
  const buttons = (markup) => [...markup.matchAll(/<button[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(buttons(html).at(-1), 'gg-select-menu-btn', 'the last button of the toolbar');
  assert.doesNotMatch(html, /gg-select-all-btn|gg-select-none-btn/);
  assert.doesNotMatch(html, /gg-selected-count/, 'no count while the selection is off');
  assert.doesNotMatch(html, /gg-compare-btn/);
  state.selecting = true;
  state.checkedHashes = new Set(['a', 'c', 'gone']);
  html = gitGraphControlBarHtml({ id: 'proj-cmp-toolbar' }, state);
  assert.match(html, /Compare 2/, 'a ticked commit no longer loaded does not count');
  assert.match(html, /2 selected/);
  assert.equal(buttons(html).at(-1), 'gg-select-menu-btn');
  assert.ok(html.indexOf('gg-terminal-btn') < html.indexOf('gg-selected-count'), 'the count goes with the "•••"');
});

test('the selection is off by default; its menu turns it on, then selects, inverts and cancels', () => {
  const state = view.gitGraphState('proj-cmp-select-menu');
  assert.equal(state.selecting, false);
  state.rows = [{ hash: 'c' }, { hash: 'b' }, { hash: 'a' }];
  const project = { id: 'proj-cmp-select-menu' };
  const body = fakeElement();
  const labels = (items) => items.filter((i) => i.label).map((i) => i.label);
  assert.deepEqual(labels(view.gitGraphSelectionMenuItems(project, state, body)), ['Enable Selection']);
  view.gitGraphSelectionMenuItems(project, state, body)[0].onClick();
  assert.equal(state.selecting, true);
  let items = view.gitGraphSelectionMenuItems(project, state, body);
  assert.deepEqual(labels(items), ['Select All', 'Deselect All', 'Invert Selection', 'Cancel Selection']);
  assert.equal(items.find((i) => i.label === 'Deselect All').disabled, true);
  items.find((i) => i.label === 'Select All').onClick();
  assert.deepEqual([...state.checkedHashes].sort(), ['a', 'b', 'c']);
  state.checkedHashes = new Set(['a']);
  view
    .gitGraphSelectionMenuItems(project, state, body)
    .find((i) => i.label === 'Invert Selection')
    .onClick();
  assert.deepEqual([...state.checkedHashes].sort(), ['b', 'c']);
  view
    .gitGraphSelectionMenuItems(project, state, body)
    .find((i) => i.label === 'Cancel Selection')
    .onClick();
  assert.equal(state.selecting, false);
  assert.equal(state.checkedHashes.size, 0);
});

test('Compare opens the popup on the ticked commits oldest first, or a window of their own; nothing outside 2 to 4', () => {
  const state = view.gitGraphState('proj-cmp-open');
  state.selectedRepo = '/repo';
  state.rows = [
    { hash: '#uncommitted', kind: 'uncommitted' },
    { hash: 'e', shortHash: 'eee' },
    { hash: 'd', shortHash: 'ddd' },
    { hash: 'c', shortHash: 'ccc' },
    { hash: 'b', shortHash: 'bbb' },
    { hash: 'a', shortHash: 'aaa' },
  ];
  const project = { id: 'proj-cmp-open' };
  const popups = [];
  const windows = [];
  global.gitGraphShowComparePopup = (spec) => popups.push(spec);
  global.window = {
    api: {
      openGitCompareWindow: (...args) => {
        windows.push(args);
        return Promise.resolve(true);
      },
    },
  };
  try {
    state.checkedHashes = new Set(['#uncommitted', 'a', 'd']);
    const spec = view.gitGraphOpenCompare(project, state, { inWindow: false });
    assert.deepEqual(spec.hashes, ['a', 'd', '#uncommitted']);
    assert.deepEqual(spec.labels, ['aaa', 'ddd', 'Uncommitted']);
    assert.equal(popups.length, 1);
    view.gitGraphOpenCompare(project, state, { inWindow: true });
    assert.deepEqual(spec.subjects, ['', '', 'Uncommitted Changes']);
    assert.deepEqual(windows[0], ['proj-cmp-open', '/repo', ['a', 'd', '#uncommitted'], ['aaa', 'ddd', 'Uncommitted'], ['', '', 'Uncommitted Changes']]);

    state.checkedHashes = new Set(['a']);
    assert.equal(view.gitGraphOpenCompare(project, state, { inWindow: false }), null);
    state.checkedHashes = new Set(['a', 'b', 'c', 'd', 'e']);
    assert.equal(view.gitGraphOpenCompare(project, state, { inWindow: false }), null);
    assert.equal(popups.length, 1, 'no popup for 1 or 5 commits');
  } finally {
    global.gitGraphShowComparePopup = compareModule.gitGraphShowComparePopup;
  }
});
