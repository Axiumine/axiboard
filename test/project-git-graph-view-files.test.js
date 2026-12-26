// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab: a file open in the record of a commit, under its text.
const srcPaths = require('../testing/paths');
const { fakeScrollBody, inlineDetailsState } = require('../testing/git-graph/view-rig');
const { realDocument } = require('../testing/git-graph/dom');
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
const {
  gitGraphRowsHtml, gitGraphDetailsBodyHtml,
} = require('../testing/git-graph/markup.tsx');

// === A file open in the record, under the commit's text ===

function fileRecordState(id) {
  const state = inlineDetailsState(id);
  state.selectedHash = 'c2';
  state.headHash = 'c3';
  state.detailsLoading = false;
  state.detailsData = {
    mode: 'single', hash: 'c2', kind: 'commit',
    commit: { hash: 'c2', shortHash: 'c2short', subject: 'second', parents: ['c1'] },
    files: [{ path: 'src/a.js', status: 'modified' }, { path: 'src/new.js', oldPath: 'src/old.js', status: 'renamed' }],
  };
  return state;
}

/** window.api recording every call, answering file reads with two sides. */
function fileApi(calls) {
  const record = (name) => (...args) => { calls.push([name, ...args]); return Promise.resolve(name === 'getGitGraphFileAtRevision' ? { ok: true, content: 'at rev' } : { ok: true, oldContent: 'old', newContent: 'new' }); };
  return { api: { getGitGraphFileDiffBetween: record('getGitGraphFileDiffBetween'), getGitGraphFileAtRevision: record('getGitGraphFileAtRevision'), openGitFileWindow: record('openGitFileWindow') } };
}

test('a click on the open commit closes its record and it stays closed; the second click of a double-click leaves it open', () => {
  const state = fileRecordState('proj-toggle-1');
  const project = { id: 'proj-toggle-1' };
  const body = fakeScrollBody();
  const el = { dataset: { ggHash: 'c2' } };
  view.gitGraphHandleRowClick(project, state, body, el, { detail: 2 });
  assert.equal(state.detailsData.hash, 'c2', 'a double-click (checkout) does not close it');
  view.gitGraphHandleRowClick(project, state, body, el, { detail: 1 });
  assert.equal(state.detailsData, null, 'clicked again, the record closes');
  assert.equal(state.selectedHash, null);
});

test('a click on another commit opens that one instead', () => {
  const state = fileRecordState('proj-toggle-2');
  const project = { id: 'proj-toggle-2' };
  const body = fakeScrollBody();
  global.window = { api: { getGitGraphCommitDetail: () => new Promise(() => {}) } };
  view.gitGraphHandleRowClick(project, state, body, { dataset: { ggHash: 'c1' } }, { detail: 1 });
  assert.equal(state.detailsData.hash, 'c1');
  assert.equal(state.selectedHash, 'c1');
});

test('a file clicked in the record opens under the commit text, not over the window, with Expand and a window of its own', async () => {
  const state = fileRecordState('proj-file-1');
  const project = { id: 'proj-file-1' };
  const body = fakeScrollBody();
  const calls = [];
  global.window = fileApi(calls);
  // The overlay is drawn at the end of a real body (D2b: a live React root, through a portal).
  global.document = realDocument();
  const overlay = () => global.document.getElementById('gg-diff-host');
  try {
    const file = view.gitGraphOpenFileDiff(project, state, body, { path: '/repo' }, 'src/a.js');
    assert.equal(state.openFile, file);
    assert.deepEqual([file.fromRev, file.toRev, file.kind], ['c2^', 'c2', 'diff']);
    assert.equal(state.lastViewedFilePath, 'src/a.js');
    assert.equal(overlay(), null, 'no overlay');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls[0], ['getGitGraphFileDiffBetween', 'proj-file-1', '/repo', 'c2^', 'c2', 'src/a.js']);
    assert.equal(file.loading, false);

    const html = gitGraphDetailsBodyHtml(state);
    assert.match(html, /gg-details-has-file/);
    assert.ok(html.indexOf('gg-details-text') < html.indexOf('gg-details-diff'), 'the file sits under the commit text');
    assert.match(html, /id="gg-file-expand"/);
    assert.match(html, /id="gg-file-window"/);
    assert.match(html, /class="gg-file-row gg-file-row-open" data-gg-kind="file" data-gg-file-path="src\/a\.js"/);

    assert.equal(view.gitGraphExpandOpenFile(state), true, 'Expand opens it over the window');
    assert.ok(overlay());
    assert.equal(calls.length, 1, 'with what was already read');
  } finally { view.gitGraphCloseDiffHost(); delete global.document; }
});

test('a renamed file is read under its old path on the old side; the menu opens the file at its revision and against the working file', async () => {
  const state = fileRecordState('proj-file-2');
  const project = { id: 'proj-file-2' };
  const body = fakeScrollBody();
  const calls = [];
  global.window = fileApi(calls);
  view.gitGraphOpenFileDiff(project, state, body, { path: '/repo' }, 'src/new.js');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(calls.some(c => c[0] === 'getGitGraphFileAtRevision' && c[3] === 'c2^' && c[4] === 'src/old.js'));
  assert.equal(state.openFile.oldPath, 'src/old.js');

  calls.length = 0;
  const atRev = view.gitGraphViewFileAtRevision(project, state, body, { path: '/repo' }, { path: 'src/a.js' });
  assert.deepEqual([atRev.kind, atRev.toRev], ['revision', 'c2']);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls[0], ['getGitGraphFileAtRevision', 'proj-file-2', '/repo', 'c2', 'src/a.js']);

  const working = view.gitGraphOpenFileDiff(project, state, body, { path: '/repo' }, 'src/a.js', { forceWorkingTree: true });
  assert.deepEqual([working.kind, working.toRev], ['working', null]);
  await new Promise(resolve => setImmediate(resolve));
});

test('Uncommitted Changes are read from HEAD to the working tree', () => {
  const state = fileRecordState('proj-file-3');
  state.detailsData = { mode: 'single', hash: '#uncommitted', kind: 'uncommitted', files: [{ path: 'x.js', status: 'modified' }] };
  assert.deepEqual(view.gitGraphFileRevs(state, 'diff'), { fromRev: 'c3', toRev: null });
  assert.equal(view.gitGraphFileRevs(state, 'revision'), null, 'no revision to show for the working tree');
  state.headHash = null;
  assert.deepEqual(view.gitGraphFileRevs(state, 'diff'), { fromRev: 'HEAD', toRev: null });
});

test('the window button opens the file in a window of its own, with its commit for the header', async () => {
  const state = fileRecordState('proj-file-4');
  const project = { id: 'proj-file-4' };
  const body = fakeScrollBody();
  const calls = [];
  global.window = fileApi(calls);
  assert.equal(view.gitGraphOpenFileWindow(project, state), null, 'nothing open, nothing to show');
  view.gitGraphOpenFileDiff(project, state, body, { path: '/repo' }, 'src/a.js');
  const spec = view.gitGraphOpenFileWindow(project, state);
  assert.deepEqual(calls.find(c => c[0] === 'openGitFileWindow'), ['openGitFileWindow', 'proj-file-4', '/repo', {
    repo: '/repo', path: 'src/a.js', oldPath: null, status: 'modified', kind: 'diff',
    fromRev: 'c2^', toRev: 'c2', label: 'c2short', subject: 'second',
  }]);
  assert.equal(spec.label, 'c2short');
  await new Promise(resolve => setImmediate(resolve));
});

test('the open file closes with its ×, with its record, and when another record opens', async () => {
  const state = fileRecordState('proj-file-5');
  const project = { id: 'proj-file-5' };
  const body = fakeScrollBody();
  global.window = fileApi([]);
  view.gitGraphOpenFileDiff(project, state, body, { path: '/repo' }, 'src/a.js');
  view.gitGraphCloseOpenFile(project, state, body);
  assert.equal(state.openFile, null);
  assert.doesNotMatch(gitGraphDetailsBodyHtml(state), /gg-details-diff/);

  view.gitGraphOpenFileDiff(project, state, body, { path: '/repo' }, 'src/a.js');
  view.gitGraphCloseDetails(project, state, body);
  assert.equal(state.openFile, null);

  state.detailsData = fileRecordState('proj-file-5b').detailsData;
  view.gitGraphOpenFileDiff(project, state, body, { path: '/repo' }, 'src/a.js');
  global.window.api.getGitGraphCommitDetail = () => new Promise(() => {});
  view.gitGraphOpenDetails(project, state, body, state.rows[2]);
  assert.equal(state.openFile, null);
  await new Promise(resolve => setImmediate(resolve));
});

test('drawing the panel again puts the open file\'s viewer back as it was instead of building it again', () => {
  const state = fileRecordState('proj-file-6');
  const key = 'single:c2::\ndiff\nsrc/a.js';
  state.openFile = { key, detailsKey: 'single:c2::', kind: 'diff', path: 'src/a.js', loading: false, result: { ok: true, oldContent: 'a', newContent: 'b' } };
  const scroller = { scrollTop: 120, scrollLeft: 4 };
  let removed = false;
  const mounted = { ggMounted: true, ggFileKey: key, querySelectorAll: () => [scroller], remove() { removed = true; } };
  view.gitGraphKeepFileView({ querySelector: () => mounted }, state);
  assert.ok(removed, 'taken out before the panel is drawn again');
  assert.equal(state.keptFileView.host, mounted);

  scroller.scrollTop = 0; // as a node taken out of the page and put back
  let placed = null;
  const slot = { replaceWith(node) { placed = node; } };
  view.gitGraphPlaceFileView({ querySelector: (sel) => (sel === '#gg-inline-diff-body' ? slot : null) }, state);
  assert.equal(placed, mounted, 'the same viewer goes back in');
  assert.equal(scroller.scrollTop, 120, 'scrolled where it was');
  assert.equal(state.keptFileView, null);

  // A viewer for another file is not kept.
  view.gitGraphKeepFileView({ querySelector: () => ({ ...mounted, ggFileKey: 'other' }) }, state);
  assert.equal(state.keptFileView, null);
});

test('a file window shows the file\'s commit and path, then its diff', async () => {
  const calls = [];
  global.window = fileApi(calls);
  // The window is drawn as a React root: its host is a real element.
  const { document: page } = new (require('jsdom').JSDOM)('<!doctype html><body></body>').window;
  const host = page.body.appendChild(page.createElement('div'));
  const file = await view.gitGraphRenderFileWindow(host, 'proj-file-7', {
    repo: '/repo', path: 'src/a.js', kind: 'diff', fromRev: 'c2^', toRev: 'c2', status: 'modified', label: 'c2short', subject: 'second',
  });
  assert.match(host.innerHTML, /c2short/);
  assert.match(host.innerHTML, /second/);
  assert.match(host.innerHTML, /src\/a\.js/);
  assert.match(host.innerHTML, /gg-file-in-window/);
  assert.deepEqual(calls[0], ['getGitGraphFileDiffBetween', 'proj-file-7', '/repo', 'c2^', 'c2', 'src/a.js']);
  assert.equal(file.loading, false);
  assert.equal(file.error, null);
});

test('every record opens in the Tree view, even after List was chosen on the one before', async () => {
  const state = inlineDetailsState('proj-inline-8');
  const project = { id: 'proj-inline-8' };
  const body = fakeScrollBody();
  global.window = { api: { getGitGraphCommitDetail: () => Promise.resolve({ ok: true, commit: { hash: 'c2', parents: ['c1'] }, files: [] }) } };
  state.fileViewType = 'list';
  view.gitGraphOpenDetails(project, state, body, state.rows[1]);
  assert.equal(state.fileViewType, 'tree');
  await new Promise(resolve => setImmediate(resolve));
  // The "File list layout" setting is still the default when set to List.
  state.globalPrefs = { fileViewType: 'list' };
  view.gitGraphOpenDetails(project, state, body, state.rows[2]);
  assert.equal(state.fileViewType, 'list');
  await new Promise(resolve => setImmediate(resolve));
});

test('folding a folder in the Commit Details hides its files', () => {
  const state = inlineDetailsState('proj-inline-6');
  state.selectedHash = 'c2';
  state.fileViewType = 'tree';
  state.detailsData = { mode: 'single', hash: 'c2', kind: 'commit', commit: null, files: [
    { path: 'src/a.js', status: 'M', additions: 1, deletions: 0 },
    { path: 'README.md', status: 'M', additions: 1, deletions: 0 },
  ] };
  const shown = () => [...gitGraphRowsHtml({ id: 'proj-inline-6' }, state).matchAll(/data-gg-file-path="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(shown().sort(), ['README.md', 'src/a.js']);
  state.collapsedFolders.add('src');
  assert.deepEqual(shown(), ['README.md']);
});
