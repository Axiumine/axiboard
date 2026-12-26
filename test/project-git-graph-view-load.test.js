// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab: loading the graph, avatars, signatures, inline Markdown and comparing commits.
const srcPaths = require('../testing/paths');
const { fakeElement } = require('../testing/git-graph/view-rig');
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

const compareModule = require(srcPaths.file('src/renderer/views/git-graph/compare/compare.ts'));

const view = require(GG_VIEW);
const {
  gitGraphSingleCommitHeaderHtml, gitGraphRowHtml, gitGraphHeaderHtml, gitGraphControlBarHtml,
} = require('../testing/git-graph/markup.tsx');

// === A light integration-shaped test: staleness guard on the main graph load ===
// Mirrors project-git-view.js's own tested "only the latest request wins" pattern
// applied to getProjectGitGraph.

test('gitGraphLoadGraph discards an older reply once a newer load has started, regardless of resolution order', async () => {
  const state = view.gitGraphState('proj-stale-1');
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  const project = { id: 'proj-stale-1' };
  const body = fakeElement();

  const resolvers = [];
  global.window = {
    api: {
      getProjectGitGraph: () => new Promise((resolve) => resolvers.push(resolve)),
    },
  };

  const p1 = view.gitGraphLoadGraph(project, state, body, { reset: true });
  const p2 = view.gitGraphLoadGraph(project, state, body, { reset: true });

  assert.equal(resolvers.length, 2);
  // Resolve the *second* (current) request first, then the stale first one late.
  resolvers[1]({ ok: true, commits: [{ hash: 'winner', parents: [], authorDate: '2024-02-01T00:00:00Z', refs: { heads: [], remotes: [], tags: [] } }], refs: { heads: [], remotes: [], tags: [] }, hasMore: false });
  await p2;
  resolvers[0]({ ok: true, commits: [{ hash: 'stale', parents: [], authorDate: '2024-01-01T00:00:00Z', refs: { heads: [], remotes: [], tags: [] } }], refs: { heads: [], remotes: [], tags: [] }, hasMore: false });
  await p1;

  assert.equal(state.rawCommits.length, 1);
  assert.equal(state.rawCommits[0].hash, 'winner');
});

test('gitGraphLoadGraph in Load-More mode (reset:false) appends to the existing window and advances skip', async () => {
  const state = view.gitGraphState('proj-loadmore-1');
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  state.rawCommits = [{ hash: 'existing', parents: [], authorDate: '2024-01-01T00:00:00Z', refs: { heads: [], remotes: [], tags: [] } }];
  state.skip = 1;
  const project = { id: 'proj-loadmore-1' };
  const body = fakeElement();

  global.window = {
    api: {
      getProjectGitGraph: (_id, _folder, opts) => {
        assert.equal(opts.skip, 1);
        assert.equal(opts.refsUnchanged, true);
        return Promise.resolve({ ok: true, commits: [{ hash: 'more', parents: [], authorDate: '2023-12-31T00:00:00Z', refs: { heads: [], remotes: [], tags: [] } }], refs: null, hasMore: false });
      },
    },
  };

  await view.gitGraphLoadGraph(project, state, body, { reset: false });
  assert.deepEqual(state.rawCommits.map(c => c.hash), ['existing', 'more']);
  assert.equal(state.skip, 2);
});

test('gitGraphLoadGraph\'s layout recompute forwards firstParentOnly to the layout function', async () => {
  const state = view.gitGraphState('proj-fpo-1');
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  state.firstParentOnly = true;
  const project = { id: 'proj-fpo-1' };
  const body = fakeElement();
  global.window = { api: { getProjectGitGraph: () => Promise.resolve({ ok: true, commits: [], refs: { heads: [], remotes: [], tags: [] }, hasMore: false }) } };
  let capturedOpts = null;
  global.computeGitGraphLayout = (rows, order, opts) => { capturedOpts = opts; return []; };
  try {
    await view.gitGraphLoadGraph(project, state, body, { reset: true });
    assert.equal(capturedOpts && capturedOpts.firstParentOnly, true);
  } finally {
    delete global.computeGitGraphLayout;
  }
});

test('gitGraphLoadGraph surfaces a {error} reply as state.error rather than throwing', async () => {
  const state = view.gitGraphState('proj-error-1');
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  const project = { id: 'proj-error-1' };
  const body = fakeElement();
  global.window = { api: { getProjectGitGraph: () => Promise.resolve({ error: 'git not found' }) } };
  await view.gitGraphLoadGraph(project, state, body, { reset: true });
  assert.equal(state.error, 'git not found');
  assert.equal(state.loading, false);
});

test('Load More preserves the table\'s scroll position; a fresh (reset) load does not', async () => {
  const state = view.gitGraphState('proj-scroll-1');
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  state.rawCommits = [{ hash: 'existing', parents: [], authorDate: '2024-01-01T00:00:00Z', refs: { heads: [], remotes: [], tags: [] } }];
  state.skip = 1;
  const project = { id: 'proj-scroll-1' };
  // A real body (D2b: the tab is a live React root): each draw makes a new .gg-table-wrap, scrolled to the top.
  const body = realBody();
  view.gitGraphPaint(project, state, body);
  body.querySelector('.gg-table-wrap').scrollTop = 400;

  global.window = { api: { getProjectGitGraph: () => Promise.resolve({ ok: true, commits: [{ hash: 'more', parents: [], authorDate: '2023-12-31T00:00:00Z', refs: { heads: [], remotes: [], tags: [] } }], refs: null, hasMore: false }) } };

  await view.gitGraphLoadGraph(project, state, body, { reset: false });
  assert.equal(body.querySelector('.gg-table-wrap').scrollTop, 400, 'Load More must not reset scroll to the top');

  body.querySelector('.gg-table-wrap').scrollTop = 777;
  global.window = { api: { getProjectGitGraph: () => Promise.resolve({ ok: true, commits: [], refs: { heads: [], remotes: [], tags: [] }, hasMore: false }) } };
  await view.gitGraphLoadGraph(project, state, body, { reset: true });
  assert.equal(body.querySelector('.gg-table-wrap').scrollTop, 0, 'a fresh load lands on a new row set at the top');
});

// === Avatars ===

test('gitGraphAvatarHtml renders an <img> when a URL is known, a lettered placeholder otherwise — both carrying data-gg-avatar-email', () => {
  const withUrl = render.gitGraphAvatarHtml('Jane@Example.com', 'axiboard-preview://abc');
  assert.match(withUrl, /<img/);
  assert.match(withUrl, /data-gg-avatar-email="jane@example.com"/);
  const placeholder = render.gitGraphAvatarHtml('Jane@Example.com', null);
  assert.doesNotMatch(placeholder, /<img/);
  assert.match(placeholder, />J</);
});

test('gitGraphAvatarsEnabled: a per-repo override beats the global default in either direction', () => {
  assert.equal(view.gitGraphAvatarsEnabled({ repoConfig: { fetchAvatars: true }, globalFetchAvatars: false }), true);
  assert.equal(view.gitGraphAvatarsEnabled({ repoConfig: { fetchAvatars: false }, globalFetchAvatars: true }), false);
  assert.equal(view.gitGraphAvatarsEnabled({ repoConfig: { fetchAvatars: null }, globalFetchAvatars: true }), true);
  assert.equal(view.gitGraphAvatarsEnabled({ repoConfig: null, globalFetchAvatars: false }), false);
});

test('gitGraphAvatarUrlFor reads the per-viewer cache case-insensitively, and returns null on a cache miss', () => {
  const state = { avatarCache: new Map([['jane@example.com', 'axiboard-preview://abc']]) };
  assert.equal(view.gitGraphAvatarUrlFor(state, 'Jane@Example.com'), 'axiboard-preview://abc');
  assert.equal(view.gitGraphAvatarUrlFor(state, 'nobody@example.com'), null);
  assert.equal(view.gitGraphAvatarUrlFor({ avatarCache: new Map() }, ''), null);
});

// === Signature status ===

test('gitGraphSignatureStatusBucket buckets git\'s %G? codes into good/bad/unknown/none', () => {
  assert.equal(render.gitGraphSignatureStatusBucket('G'), 'good');
  assert.equal(render.gitGraphSignatureStatusBucket('U'), 'good');
  assert.equal(render.gitGraphSignatureStatusBucket('B'), 'bad');
  assert.equal(render.gitGraphSignatureStatusBucket('E'), 'unknown');
  assert.equal(render.gitGraphSignatureStatusBucket('N'), 'none');
  assert.equal(render.gitGraphSignatureStatusBucket(undefined), 'none');
});

test('gitGraphSignatureBadgeHtml renders nothing without a signature, and a titled badge with one', () => {
  assert.equal(render.gitGraphSignatureBadgeHtml(null), '');
  assert.equal(render.gitGraphSignatureBadgeHtml({ status: 'N' }), '');
  const html = render.gitGraphSignatureBadgeHtml({ status: 'G', signer: 'Jane <jane@example.com>' });
  assert.match(html, /gg-signature-good/);
  assert.match(html, /Jane/);
});

test('gitGraphSingleCommitHeaderHtml only shows the signature badge when RepoConfig.showSignatureStatus is on', () => {
  const commit = { hash: 'abc', parents: [], authorName: 'Jane', authorEmail: 'jane@example.com', authorDate: '2024-01-01T00:00:00Z', commitDate: '2024-01-01T00:00:00Z', committerName: 'Jane', body: '', signature: { status: 'G', signer: 'Jane' } };
  const off = gitGraphSingleCommitHeaderHtml(commit, 'commit', { repoConfig: { showSignatureStatus: false } });
  assert.doesNotMatch(off, /gg-signature-badge/);
  const on = gitGraphSingleCommitHeaderHtml(commit, 'commit', { repoConfig: { showSignatureStatus: true } });
  assert.match(on, /gg-signature-badge/);
});

test('gitGraphLinkifySubject wraps every issue-regex match in its built URL, leaving the rest as plain escaped text', () => {
  const issueLinking = { regex: '#(\\d+)', url: 'https://issues.example.test/$1' };
  const html = view.gitGraphLinkifySubject('Fix widget rendering glitch (#42)', issueLinking);
  assert.equal(html, 'Fix widget rendering glitch (<a class="gg-link" data-gg-kind="link" href="https://issues.example.test/42" target="_blank" rel="noopener">#42</a>)');
  assert.equal(view.gitGraphLinkifySubject('no issue ref here', issueLinking), 'no issue ref here');
  assert.equal(view.gitGraphLinkifySubject('<script>', issueLinking), '&lt;script&gt;');
  assert.equal(view.gitGraphLinkifySubject('plain subject', null), 'plain subject');
});

test('gitGraphSingleCommitHeaderHtml shows the Subject field, with Issue Linking applied when configured', () => {
  const commit = { hash: 'abc', parents: [], subject: 'Fix thing (#7)', authorName: 'Jane', authorEmail: 'jane@example.com', authorDate: '2024-01-01T00:00:00Z', commitDate: '2024-01-01T00:00:00Z', committerName: 'Jane', body: '' };
  const state = { repoConfig: { issueLinking: { regex: '#(\\d+)', url: 'https://issues.example.test/$1' } } };
  const html = gitGraphSingleCommitHeaderHtml(commit, 'commit', state);
  assert.match(html, /Subject:/);
  assert.match(html, /href="https:\/\/issues\.example\.test\/7"/);
});

// === Minimal inline Markdown ===

test('gitGraphRenderMarkdownInline wraps bold/italic/bold-italic/inline-code, and only ever operates on already-escaped text', () => {
  assert.equal(render.gitGraphRenderMarkdownInline('**bold**'), '<strong>bold</strong>');
  assert.equal(render.gitGraphRenderMarkdownInline('*italic*'), '<em>italic</em>');
  assert.equal(render.gitGraphRenderMarkdownInline('***both***'), '<strong><em>both</em></strong>');
  assert.equal(render.gitGraphRenderMarkdownInline('`code`'), '<code>code</code>');
  // Already-escaped, so a literal "<script>" in the input can never survive to here as a real tag.
  assert.equal(render.gitGraphRenderMarkdownInline('&lt;script&gt;'), '&lt;script&gt;');
});

test('gitGraphLinkifyBody applies Markdown only when enabled, after which URL linkification still runs', () => {
  const plain = view.gitGraphLinkifyBody('**bold** see https://example.com', false);
  assert.doesNotMatch(plain, /<strong>/);
  assert.match(plain, /<a class="gg-link"/);
  const withMarkdown = view.gitGraphLinkifyBody('**bold** see https://example.com', true);
  assert.match(withMarkdown, /<strong>bold<\/strong>/);
  assert.match(withMarkdown, /<a class="gg-link"/);
});

test('gitGraphLinkifyBody never lets a quote character in the commit body break out of the href attribute', () => {
  const hostile = 'see https://x" onmouseover="fetch(\'https://evil/\')';
  const html = view.gitGraphLinkifyBody(hostile, false);
  // The injected text does still appear (as inert text after the closed
  // </a>, and inside a second auto-linked https://evil/ href) — what must
  // never happen is "onmouseover" landing inside a tag's own attribute list.
  const firstTag = /<a\b[^>]*>/.exec(html);
  assert.ok(firstTag, 'expected the first https:// match to still be linkified');
  assert.doesNotMatch(firstTag[0], /onmouseover/, 'the quote must end the href, not open a live attribute inside the <a> tag');
  assert.match(firstTag[0], /^<a class="gg-link" data-gg-kind="link" href="https:\/\/x" target="_blank" rel="noopener">$/);
});

// === Commit Comparison is order-independent (ancestor always "from") ===

test('gitGraphIsAncestor walks parent links through the loaded window', () => {
  const rows = [
    { hash: 'c3', parents: ['c2'] },
    { hash: 'c2', parents: ['c1'] },
    { hash: 'c1', parents: [] },
  ];
  assert.equal(view.gitGraphIsAncestor(rows, 'c1', 'c3'), true);
  assert.equal(view.gitGraphIsAncestor(rows, 'c3', 'c1'), false);
  assert.equal(view.gitGraphIsAncestor(rows, 'c1', 'c1'), false, 'a commit is not its own ancestor');
});

/** Records the comparisons opened over the History instead of drawing them. */
function capturePopups() {
  const popups = [];
  global.gitGraphShowComparePopup = (spec) => popups.push(spec);
  return { popups, restore: () => { global.gitGraphShowComparePopup = compareModule.gitGraphShowComparePopup; } };
}

test('Ctrl-clicking a commit with another open closes the open one and compares the two over the History, the older first', () => {
  const state = view.gitGraphState('proj-cmp-1');
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  state.rows = [
    { hash: 'newer', shortHash: 'newer12', subject: 'Second change', parents: ['older'] },
    { hash: 'older', shortHash: 'older12', subject: 'First change', parents: [] },
  ];
  state.selectedHash = 'newer'; // clicked first, its record open
  state.detailsData = { mode: 'single', hash: 'newer' };
  const project = { id: 'proj-cmp-1' };
  const body = fakeElement();
  const capture = capturePopups();
  try {
    const el = { dataset: { ggHash: 'older' } }; // ctrl-clicked second
    view.gitGraphHandleRowClick(project, state, body, el, { ctrlKey: true });
    assert.equal(state.detailsData, null, 'the open record closes');
    assert.equal(state.selectedHash, null);
    assert.equal(capture.popups.length, 1);
    assert.deepEqual(capture.popups[0], {
      projectId: 'proj-cmp-1', repoPath: '/repo', hashes: ['older', 'newer'],
      labels: ['older12', 'newer12'], subjects: ['First change', 'Second change'],
    });
  } finally { capture.restore(); }
});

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
    assert.equal(view.gitGraphBuildMenuCtx(project, state, body, repo, null).compareBase, null);
    view.gitGraphBuildMenuCtx(project, state, body, repo, null).onSelectForCompare('newer');
    assert.ok(state.checkedHashes.has('newer'), 'Select for Compare ticks the commit');
    assert.equal(state.selecting, true, 'and turns the selection on, so the tick shows');
    assert.equal(view.gitGraphBuildMenuCtx(project, state, body, repo, null).isChecked('newer'), true);
    assert.equal(state.detailsData, null, 'ticking does not open the details');
    assert.deepEqual(view.gitGraphBuildMenuCtx(project, state, body, repo, null).compareBase, { hash: 'newer', label: 'newer12' });

    view.gitGraphBuildMenuCtx(project, state, body, repo, null).onCompare('older');
    assert.deepEqual(capture.popups[0].hashes, ['older', 'newer']);
    assert.deepEqual(capture.popups[0].subjects, ['A', 'B']);
    assert.equal(state.detailsData, null, 'no record opens in the History');

    // Select for Compare again unticks it.
    view.gitGraphBuildMenuCtx(project, state, body, repo, null).onSelectForCompare('newer');
    assert.equal(state.checkedHashes.has('newer'), false);
  } finally { capture.restore(); }
});

test('Compare with an open record from its right-click menu: the record closes, the comparison opens', () => {
  const state = view.gitGraphState('proj-cmp-open-record');
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  state.rows = [{ hash: 'c', shortHash: 'ccc', subject: 'C' }, { hash: 'b', shortHash: 'bbb', subject: 'B' }, { hash: 'a', shortHash: 'aaa', subject: 'A' }];
  state.checkedHashes = new Set();
  state.selectedHash = 'a';
  state.detailsData = { mode: 'single', hash: 'a', files: [] };
  const capture = capturePopups();
  try {
    const ctx = view.gitGraphBuildMenuCtx({ id: 'proj-cmp-open-record' }, state, fakeElement(), { path: '/repo' }, null);
    assert.deepEqual(ctx.compareBase, { hash: 'a', label: 'aaa' });
    ctx.onCompare('c');
    assert.equal(state.detailsData, null);
    assert.equal(state.selectedHash, null);
    assert.deepEqual(capture.popups[0].hashes, ['a', 'c']);
    // The same commit: nothing to compare.
    state.selectedHash = 'b';
    assert.equal(view.gitGraphCompareWithSelected({ id: 'proj-cmp-open-record' }, state, fakeElement(), 'b'), false);
  } finally { capture.restore(); }
});

test('painting the History again keeps the inline panel\'s files scrolled where they were, for the same record only', () => {
  const state = view.gitGraphState('proj-inline-scroll');
  state.detailsData = { mode: 'single', hash: 'abc' };
  const list = { scrollTop: 240 };
  const text = { scrollTop: 0 };
  const parts = new Map([['.gg-file-tree', list], ['.gg-details-text', text]]);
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
  state.rows = [{ hash: 'c', shortHash: 'ccc' }, { hash: 'b', shortHash: 'bbb' }, { hash: 'a', shortHash: 'aaa' }];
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
  const ticked = gitGraphRowHtml({ hash: 'b2', kind: 'commit', subject: 's', refs: { heads: [], remotes: [], tags: [] } }, {}, state, showCols, 0);
  const plain = gitGraphRowHtml({ hash: 'a1', kind: 'commit', subject: 's', refs: { heads: [], remotes: [], tags: [] } }, {}, state, showCols, 1);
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
  const buttons = (markup) => [...markup.matchAll(/<button[^>]*\bid="([^"]+)"/g)].map(m => m[1]);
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
  const labels = (items) => items.filter(i => i.label).map(i => i.label);
  assert.deepEqual(labels(view.gitGraphSelectionMenuItems(project, state, body)), ['Enable Selection']);
  view.gitGraphSelectionMenuItems(project, state, body)[0].onClick();
  assert.equal(state.selecting, true);
  let items = view.gitGraphSelectionMenuItems(project, state, body);
  assert.deepEqual(labels(items), ['Select All', 'Deselect All', 'Invert Selection', 'Cancel Selection']);
  assert.equal(items.find(i => i.label === 'Deselect All').disabled, true);
  items.find(i => i.label === 'Select All').onClick();
  assert.deepEqual([...state.checkedHashes].sort(), ['a', 'b', 'c']);
  state.checkedHashes = new Set(['a']);
  view.gitGraphSelectionMenuItems(project, state, body).find(i => i.label === 'Invert Selection').onClick();
  assert.deepEqual([...state.checkedHashes].sort(), ['b', 'c']);
  view.gitGraphSelectionMenuItems(project, state, body).find(i => i.label === 'Cancel Selection').onClick();
  assert.equal(state.selecting, false);
  assert.equal(state.checkedHashes.size, 0);
});

test('Compare opens the popup on the ticked commits oldest first, or a window of their own; nothing outside 2 to 4', () => {
  const state = view.gitGraphState('proj-cmp-open');
  state.selectedRepo = '/repo';
  state.rows = [{ hash: '#uncommitted', kind: 'uncommitted' }, { hash: 'e', shortHash: 'eee' }, { hash: 'd', shortHash: 'ddd' }, { hash: 'c', shortHash: 'ccc' }, { hash: 'b', shortHash: 'bbb' }, { hash: 'a', shortHash: 'aaa' }];
  const project = { id: 'proj-cmp-open' };
  const popups = [];
  const windows = [];
  global.gitGraphShowComparePopup = (spec) => popups.push(spec);
  global.window = { api: { openGitCompareWindow: (...args) => { windows.push(args); return Promise.resolve(true); } } };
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
