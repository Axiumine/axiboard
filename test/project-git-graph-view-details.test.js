// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab: the files of a commit, the watcher, Code Review and the inline Commit Details.
const srcPaths = require('../testing/paths');
const { dropGitGraphModules, fakeElement, fakeScrollBody, inlineDetailsState } = require('../testing/git-graph/view-rig');
const { realBody, realDocument } = require('../testing/git-graph/dom');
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

const view = require(GG_VIEW);
const {
  gitGraphSingleCommitHeaderHtml, gitGraphFileListHtml, gitGraphFileRowHtml, gitGraphRowsHtml, gitGraphDetailsBodyHtml,
} = require('../testing/git-graph/markup.tsx');

// === Commit-details file list reuses #98's tree builder ===

test('gitGraphFileListHtml (tree mode) builds folder rows via buildGitChangeTree/gitTreeRows and leaf rows carry the security-fixed escapeAttr path attribute', () => {
  const files = [
    { path: 'src/app/a.js', status: 'modified', insertions: 1, deletions: 0 },
    { path: 'src/app/b"onload=alert(1)//.js', status: 'added', insertions: 2, deletions: 0 },
  ];
  const html = gitGraphFileListHtml(files, { fileViewType: 'tree', collapsedFolders: new Set() });
  assert.match(html, /gg-tree-folder/);
  // The hostile text may still appear as inert, already-escaped text content
  // (safe); what must never happen is the quote closing an attribute early.
  assert.doesNotMatch(html, /file-path="[^"]*" onload=/);
  assert.match(html, /data-gg-file-path="src\/app\/b&quot;onload=alert\(1\)\/\/\.js"/);
});

test('gitGraphFileListHtml (list mode) shows the full relative path, not just the basename', () => {
  const files = [{ path: 'src/app/a.js', status: 'modified' }];
  const html = gitGraphFileListHtml(files, { fileViewType: 'list', collapsedFolders: new Set() });
  assert.match(html, />src\/app\/a\.js</);
});

// === Commit body: URL auto-linking never lets a quote break out of the href ===

test('gitGraphLinkifyBody auto-links a bare URL and escapes the rest', () => {
  const html = view.gitGraphLinkifyBody('see https://example.com for details');
  assert.match(html, /<a class="gg-link"[^>]*href="https:\/\/example\.com"[^>]*>https:\/\/example\.com<\/a>/);
});

test('gitGraphLinkifyBody never lets a quote character in the commit body break out of the href attribute', () => {
  const hostile = 'see https://x" onmouseover="fetch(\'https://evil/\')';
  const html = view.gitGraphLinkifyBody(hostile);
  const firstTag = /<a\b[^>]*>/.exec(html);
  assert.ok(firstTag, 'expected the first https:// match to still be linkified');
  assert.doesNotMatch(firstTag[0], /onmouseover/, 'the quote must end the href, not open a live attribute inside the <a> tag');
  assert.match(firstTag[0], /^<a class="gg-link" data-gg-kind="link" href="https:\/\/x" target="_blank" rel="noopener">$/);
});

test('gitGraphSingleCommitHeaderHtml escapes a hostile subject/author rather than trusting repo content as markup', () => {
  const commit = {
    hash: 'abc', parents: [], subject: '<img src=x onerror=alert(1)>', authorName: '<b>Eve</b>', authorEmail: 'eve@example.com',
    authorDate: '2024-01-01T00:00:00Z', commitDate: '2024-01-01T00:00:00Z', committerName: 'Eve', body: '',
  };
  const html = gitGraphSingleCommitHeaderHtml(commit, 'commit');
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /<b>Eve/);
});

// === Auto-refresh watcher: bound once, resolves the current body fresh ===
//
// gitGraphEnsureWatcherBound is a module-load singleton (see its own comment
// in project-git-graph-view.js) — it only ever runs its registration body
// once per process. To exercise that "once" behavior in isolation, this test
// loads a fresh copy of the module (dropping it from require's cache first)
// rather than relying on whichever earlier test in this file happened to
// trigger the real registration first.

test('gitGraphEnsureWatcherBound binds the repo-change listener once and repaints into the CURRENT #git-workspace-view, not whichever body was live when it first bound', async () => {
  const modulePath = GG_VIEW;
  dropGitGraphModules();

  let bindCount = 0;
  let watcherCallback = null;
  // Real bodies (D2b: the tab is a live React root, drawn into an element).
  const bodyFromFirstRender = realBody();
  const bodyAfterTabSwitch = realBody();
  let currentBody = bodyFromFirstRender;

  global.document = {
    addEventListener() {}, removeEventListener() {},
    getElementById: (id) => (id === 'git-workspace-view' ? currentBody : null),
    createElement: (tag) => realDocument().createElement(tag),
  };
  global.window = {
    api: {
      onGitGraphRepoChanged: (cb) => { watcherCallback = cb; bindCount++; },
      getProjectGitGraph: () => Promise.resolve({ ok: true, commits: [], refs: { heads: [], remotes: [], tags: [] }, hasMore: false }),
    },
  };
  const project = { id: 'proj-watcher-rebind' };
  global.selectedProject = () => project;
  global.projectTab = () => 'git'; global.projectGitView = () => 'history';

  const freshView = require(modulePath);
  try {
    const state = freshView.gitGraphState(project.id);
    state.repositories = [{ path: '/repo', git: true }];
    state.selectedRepo = '/repo';

    // Simulating the tab being opened, then left and reopened (renderProjectGitGraphTab
    // calls this on every render): only the FIRST call may actually register.
    freshView.gitGraphEnsureWatcherBound();
    freshView.gitGraphEnsureWatcherBound();
    freshView.gitGraphEnsureWatcherBound();
    assert.equal(bindCount, 1, 'a second/third render must not add a second listener');
    assert.equal(typeof watcherCallback, 'function');

    // The tab's own #ws-body element gets recreated on a tab switch (it is
    // never removed, per gitGraphStillActive's own reasoning) — simulate
    // that by pointing document.getElementById('ws-body') at a new element,
    // the way the real DOM would after the user left and came back.
    bodyFromFirstRender.innerHTML = 'untouched-by-a-later-event';
    currentBody = bodyAfterTabSwitch;

    watcherCallback('/repo');
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(bodyFromFirstRender.innerHTML, 'untouched-by-a-later-event', 'the stale first-render body must never be repainted into');
    assert.match(bodyAfterTabSwitch.innerHTML, /gg-tab-shell/, 'the watcher must resolve and repaint into the CURRENT #git-workspace-view');
  } finally {
    delete require.cache[modulePath];
  }
});

// === File-status letter ===

test('every file in the commit details shows its status letter', () => {
  assert.equal(render.gitGraphFileStatusGlyph('added'), 'A');
  assert.equal(render.gitGraphFileStatusGlyph('modified'), 'M');
  assert.equal(render.gitGraphFileStatusGlyph('deleted'), 'D');
  assert.equal(render.gitGraphFileStatusGlyph('renamed'), 'R');
  const row = gitGraphFileRowHtml({ path: 'src/a.js', status: 'deleted' }, { name: 'a.js' });
  assert.match(row, /<span class="gg-file-status gg-file-status-deleted">D<\/span>/);
});

// === Code Review file-list styling ===

test('gitGraphFileRowHtml bolds a file only while a review is active and that file is still unreviewed', () => {
  const file = { path: 'a.js', status: 'modified', insertions: 1, deletions: 0 };
  const noReview = gitGraphFileRowHtml(file, {});
  assert.doesNotMatch(noReview, /gg-file-unreviewed/);
  const activeUnreviewed = gitGraphFileRowHtml(file, { codeReview: { reviewedPaths: new Set() } });
  assert.match(activeUnreviewed, /gg-file-unreviewed/);
  const activeReviewed = gitGraphFileRowHtml(file, { codeReview: { reviewedPaths: new Set(['a.js']) } });
  assert.doesNotMatch(activeReviewed, /gg-file-unreviewed/);
});

test('gitGraphFileRowHtml marks the most-recently-viewed file with the eye indicator', () => {
  const file = { path: 'a.js', status: 'modified' };
  assert.doesNotMatch(gitGraphFileRowHtml(file, {}), /gg-file-eye/);
  assert.match(gitGraphFileRowHtml(file, { lastViewedFilePath: 'a.js' }), /gg-file-eye/);
});

// === ctx.codeReview wiring (populates the menu items git-graph-menus.js already builds) ===

test('gitGraphBuildMenuCtx exposes the active Code Review (or null) and a working onMarkFileReviewed callback', () => {
  const state = view.gitGraphState('proj-codereview-ctx-1');
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  state.rows = [];
  const project = { id: 'proj-codereview-ctx-1' };
  const body = fakeElement();
  const repo = { path: '/repo' };

  const ctxNoReview = view.gitGraphBuildMenuCtx(project, state, body, repo, null);
  assert.equal(ctxNoReview.codeReview, null);

  state.codeReview = { key: 'abc', reviewedPaths: new Set(['a.js']) };
  const ctxWithReview = view.gitGraphBuildMenuCtx(project, state, body, repo, null);
  assert.equal(ctxWithReview.codeReview.key, 'abc');
  assert.ok(ctxWithReview.codeReview.reviewedPaths.has('a.js'));
  assert.equal(typeof ctxWithReview.onMarkFileReviewed, 'function');
});

/** Index of each row and of the inline panel in the rows markup. */
function inlineOrder(html) {
  return [...html.matchAll(/data-gg-hash="(c\d)" data-row-index|id="gg-details-inline"/g)].map(m => m[1] || 'details');
}

test('the inline Commit Details sit right under the clicked row, not after the last loaded one', () => {
  const state = inlineDetailsState('proj-inline-1');
  state.selectedHash = 'c2';
  state.detailsData = { mode: 'single', hash: 'c2', kind: 'commit', commit: null, files: [] };
  assert.deepEqual(inlineOrder(gitGraphRowsHtml({ id: 'proj-inline-1' }, state)), ['c3', 'c2', 'details', 'c1']);
});

test('a comparison opens under the row clicked first, and a commit no longer loaded still shows its details at the end', () => {
  const state = inlineDetailsState('proj-inline-2');
  state.selectedHash = 'c3';
  state.compareHash = 'c1';
  state.detailsData = { mode: 'compare', fromHash: 'c1', toHash: 'c3', files: [] };
  assert.deepEqual(inlineOrder(gitGraphRowsHtml({ id: 'proj-inline-2' }, state)), ['c3', 'details', 'c2', 'c1']);

  state.selectedHash = 'gone';
  state.detailsData = { mode: 'single', hash: 'gone', kind: 'commit', commit: null, files: [] };
  assert.deepEqual(inlineOrder(gitGraphRowsHtml({ id: 'proj-inline-2' }, state)), ['c3', 'c2', 'c1', 'details']);
});

test('opening, loading and closing the inline details never jumps the table back to the top', async () => {
  const state = inlineDetailsState('proj-inline-3');
  const project = { id: 'proj-inline-3' };
  const body = fakeScrollBody();
  global.window = { api: { getGitGraphCommitDetail: () => Promise.resolve({ ok: true, commit: { hash: 'c2', parents: ['c1'] }, files: [] }) } };
  body.querySelector('.gg-table-wrap').scrollTop = 400;

  view.gitGraphOpenDetails(project, state, body, state.rows[1]);
  assert.equal(body.querySelector('.gg-table-wrap').scrollTop, 400, 'the loading paint keeps the scroll position');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.detailsLoading, false);
  assert.equal(body.querySelector('.gg-table-wrap').scrollTop, 400, 'the loaded paint keeps the scroll position');

  view.gitGraphCloseDetails(project, state, body);
  assert.equal(body.querySelector('.gg-table-wrap').scrollTop, 400, 'closing keeps the scroll position');
});

/** A wrap/row/panel trio with fixed geometry, in the wrap's own coordinates. */
function centeringFixture({ scrollTop, clientHeight, headHeight, rowTop, rowHeight, panelHeight }) {
  const wrap = {
    scrollTop, clientHeight,
    getBoundingClientRect: () => ({ top: 100 }),
    querySelector: (sel) => (sel === '.gg-thead' ? { offsetHeight: headHeight } : null),
  };
  const at = (top, height) => () => ({ top: 100 + top - wrap.scrollTop, bottom: 100 + top + height - wrap.scrollTop });
  const row = { classList: { contains: (c) => c === 'gg-row' }, getBoundingClientRect: at(rowTop, rowHeight) };
  const panel = {
    previousElementSibling: row,
    closest: (sel) => (sel === '.gg-table-wrap' ? wrap : null),
    getBoundingClientRect: at(rowTop + rowHeight, panelHeight),
  };
  return { wrap, panel };
}

test('auto-center waits for the loaded details, then centers the row and its panel inside the table only', () => {
  const state = inlineDetailsState('proj-inline-4');
  const { wrap, panel } = centeringFixture({ scrollTop: 0, clientHeight: 600, headHeight: 30, rowTop: 1000, rowHeight: 24, panelHeight: 200 });
  state.detailsJustOpened = true;
  state.detailsLoading = true;
  view.gitGraphMaybeAutoCenterDetails(state, panel);
  assert.equal(wrap.scrollTop, 0, 'a "Loading…" placeholder is not worth scrolling to');
  assert.equal(state.detailsJustOpened, true);

  state.detailsLoading = false;
  view.gitGraphMaybeAutoCenterDetails(state, panel);
  // 570px visible under the 30px header, a 224px block: (570 - 224) / 2 = 173 above it.
  assert.equal(wrap.scrollTop, 1000 - 30 - 173);
  assert.equal(state.detailsJustOpened, false, 'only once per open');

  const before = wrap.scrollTop;
  view.gitGraphMaybeAutoCenterDetails(state, panel);
  assert.equal(wrap.scrollTop, before, 'a later repaint of the same open panel leaves the scroll alone');
});

test('a panel taller than the table puts its row at the top; with auto-center off it only scrolls what is out of view', () => {
  const tall = centeringFixture({ scrollTop: 0, clientHeight: 600, headHeight: 30, rowTop: 1000, rowHeight: 24, panelHeight: 900 });
  const state = inlineDetailsState('proj-inline-5');
  state.detailsJustOpened = true;
  view.gitGraphMaybeAutoCenterDetails(state, tall.panel);
  assert.equal(tall.wrap.scrollTop, 1000 - 30);

  state.autoCenterDetails = false;
  const visible = centeringFixture({ scrollTop: 900, clientHeight: 600, headHeight: 30, rowTop: 1000, rowHeight: 24, panelHeight: 200 });
  state.detailsJustOpened = true;
  view.gitGraphMaybeAutoCenterDetails(state, visible.panel);
  assert.equal(visible.wrap.scrollTop, 900, 'already fully in view: no scroll');

  const below = centeringFixture({ scrollTop: 600, clientHeight: 600, headHeight: 30, rowTop: 1000, rowHeight: 24, panelHeight: 200 });
  state.detailsJustOpened = true;
  view.gitGraphMaybeAutoCenterDetails(state, below.panel);
  assert.equal(below.wrap.scrollTop, 1224 - 600, 'just enough for the bottom of the panel to show');
});

test('beside an inline panel a lane change still bends within one row, then the line runs straight', () => {
  const rows = [{ hash: 'child', kind: 'commit', parents: ['parent'] }, { hash: 'parent', kind: 'commit', parents: [] }];
  const layout = [
    { lane: 1, colorIndex: 0, edges: [{ parentHash: 'parent', toLane: 0, viaLane: 1, style: 'same-lane' }] },
    { lane: 0, colorIndex: 0, edges: [] },
  ];
  const pathOf = (svg) => /<path d="([^"]+)"/.exec(svg)[1];
  // Rows 30px tall, side by side: one curve across the row gap, as always.
  assert.doesNotMatch(pathOf(render.gitGraphRenderGraphSvg(rows, layout, { rowY: [15, 45], height: 60, bendHeight: 30 })), / L/);

  // A 200px panel under the child: straight down its own lane, then one row's bend.
  const d = pathOf(render.gitGraphRenderGraphSvg(rows, layout, { rowY: [15, 245], height: 260, bendHeight: 30 }));
  const lane = (n) => render.GG_LANE_WIDTH / 2 + n * render.GG_LANE_WIDTH;
  assert.equal(d, `M${lane(1)} 15 L${lane(1)} 45 L${lane(1)} 215 C${lane(1)} 230, ${lane(0)} 230, ${lane(0)} 245`);
});

test('Tree/List and Code Review share one bar above the files, the files on the left and the commit text on the right', () => {
  const state = inlineDetailsState('proj-inline-7');
  state.detailsData = { mode: 'single', hash: 'c2', kind: 'commit', commit: { hash: 'c2', parents: ['c1'] }, files: [] };
  const html = gitGraphDetailsBodyHtml(state);
  const bar = /<div class="gg-details-files-bar">([\s\S]*?)<\/div>\s*<div class="gg-empty-row">/.exec(html);
  assert.ok(bar, 'the bar sits right above the file list');
  assert.match(bar[1], /data-view="tree"/);
  assert.match(bar[1], /data-view="list"/);
  assert.match(bar[1], /Start Code Review/);
  assert.ok(html.indexOf('gg-details-files') < html.indexOf('gg-details-side'), 'the files come first, on the left');
  assert.ok(html.indexOf('gg-details-side') < html.indexOf('gg-details-text'), 'the commit text is on the right');
  assert.doesNotMatch(html, /gg-details-has-file|gg-details-diff/, 'no file pane until a file is opened');
});
