// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Renderer-logic tests for the Git Graph tab: its pure render helpers, and what carries a lane or repository colour.
const srcPaths = require('../testing/paths');
const {
  fakeElement, GG_API, GG_WEB, ggNoRefs, ggCommit, ggMulti, ggFill, flush, bodyWithMenu, anchorStub,
} = require('../testing/git-graph/view-rig');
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

const view = require(GG_VIEW);
const {
  gitGraphHeaderHtml, gitGraphRowsHtml,
} = require('../testing/git-graph/markup.tsx');

// === Pure helpers: git-graph-render.js ===

test('gitGraphFormatDate covers all five date-format variants', () => {
  const iso = '2019-03-24T21:34:00Z';
  assert.match(render.gitGraphFormatDate(iso, 'date-time'), /24 Mar 2019 \d{2}:\d{2}/);
  assert.equal(render.gitGraphFormatDate(iso, 'date-only'), '24 Mar 2019');
  assert.match(render.gitGraphFormatDate(iso, 'iso'), /^2019-03-24 \d{2}:\d{2}$/);
  assert.equal(render.gitGraphFormatDate(iso, 'iso-date-only'), '2019-03-24');
  const relative = render.gitGraphFormatDate(new Date(Date.now() - 5 * 60000).toISOString(), 'relative');
  assert.match(relative, /minute/);
});

test('gitGraphBuildLayoutInput always puts Uncommitted at the top and attaches stashes as single-parent pseudo-commits', () => {
  const commits = [
    { hash: 'c2', parents: ['c1'], authorDate: '2024-01-02T00:00:00Z', isHead: true, refs: { heads: [], remotes: [], tags: [] } },
    { hash: 'c1', parents: [], authorDate: '2024-01-01T00:00:00Z', refs: { heads: [], remotes: [], tags: [] } },
  ];
  const stashes = [{ hash: 's1', index: 0, baseCommitHash: 'c1', message: 'WIP', date: '2024-01-01T12:00:00Z' }];
  const merged = render.gitGraphBuildLayoutInput(commits, stashes, { changeCount: 3 }, 'c2');
  assert.equal(merged[0].kind, 'uncommitted');
  assert.equal(merged[0].hash, '#uncommitted');
  assert.equal(merged[0].parents[0], 'c2');
  assert.ok(merged.some(r => r.kind === 'stash' && r.hash === 's1' && r.parents[0] === 'c1'));
  // Real commits are untouched (still 'commit' kind) and still present.
  assert.ok(merged.some(r => r.hash === 'c2' && r.kind === 'commit'));
});

test('gitGraphBuildLayoutInput keeps git order, so a rebased parent with a newer author date never lands above its child', () => {
  const commits = [
    { hash: 'child', parents: ['parent'], authorDate: '2024-01-01T00:00:00Z', commitDate: '2024-01-05T00:00:00Z', refs: { heads: [], remotes: [], tags: [] } },
    { hash: 'parent', parents: [], authorDate: '2024-01-03T00:00:00Z', commitDate: '2024-01-04T00:00:00Z', refs: { heads: [], remotes: [], tags: [] } },
  ];
  const stashes = [{ hash: 's1', index: 0, baseCommitHash: 'parent', message: 'WIP', date: '2024-01-06T00:00:00Z' }];
  const merged = render.gitGraphBuildLayoutInput(commits, stashes, null, 'child');
  const at = hash => merged.findIndex(r => r.hash === hash);
  assert.ok(at('child') < at('parent'));
  assert.ok(at('s1') < at('parent'), 'a stash stays above the commit it was taken from');
});

test('gitGraphBuildLayoutInput holds back a stash until the commit it was taken from is loaded', () => {
  const commits = [{ hash: 'c1', parents: ['c0'], commitDate: '2024-01-02T00:00:00Z', refs: { heads: [], remotes: [], tags: [] } }];
  const stashes = [{ hash: 's-old', index: 0, baseCommitHash: 'not-loaded', message: 'WIP', date: '2024-01-03T00:00:00Z' }];
  const merged = render.gitGraphBuildLayoutInput(commits, stashes, null, 'c1');
  assert.equal(merged.some(r => r.hash === 's-old'), false);
});

test('gitGraphFallbackLayout: a minimal one-lane-no-edges stand-in, used only when the real layout function is not loaded', () => {
  const commits = [
    { hash: 'c', parents: ['b'] }, { hash: 'b', parents: ['a'] }, { hash: 'a', parents: [] },
  ];
  const layout = render.gitGraphFallbackLayout(commits);
  assert.deepEqual(layout.map(r => r.hash), ['c', 'b', 'a']);
  assert.deepEqual(layout.map(r => r.lane), [0, 0, 0]);
  assert.deepEqual(layout.map(r => r.edges), [[], [], []]);
});

test('gitGraphResolveLayoutFn picks the real computeGitGraphLayout when it is loaded, the fallback otherwise', () => {
  assert.equal(render.gitGraphResolveLayoutFn(), render.gitGraphFallbackLayout);
  global.computeGitGraphLayout = () => [];
  try {
    assert.equal(render.gitGraphResolveLayoutFn(), global.computeGitGraphLayout);
  } finally {
    delete global.computeGitGraphLayout;
  }
});

test('gitGraphRenderRefPills: combined local+remote pill carries the two independently-hit-testable regions', () => {
  const commit = {
    hash: 'abc123', isHead: true,
    refs: { heads: ['main'], remotes: [{ remote: 'origin', name: 'main' }], tags: [] },
  };
  const html = render.gitGraphRenderRefPills(commit, { headBranchName: 'main' });
  assert.match(html, /data-gg-kind="branch"[^>]*data-gg-ref-type="local"/);
  assert.match(html, /data-gg-kind="remote-branch"[^>]*data-gg-ref-type="remote"/);
  assert.match(html, /gg-pill-head/); // HEAD emphasis on the matching local pill
});

test('gitGraphRenderRefPills: no HEAD emphasis when the branch name is not the checked-out one', () => {
  const commit = { hash: 'x', isHead: false, refs: { heads: ['feature'], remotes: [], tags: [] } };
  const html = render.gitGraphRenderRefPills(commit, { headBranchName: 'main' });
  assert.equal(html.includes('gg-pill-head'), false);
});

test('gitGraphRenderRefPills: local branch with no same-named remote gets its own single pill, not a combined pair', () => {
  const commit = { hash: 'x', refs: { heads: ['solo'], remotes: [{ remote: 'origin', name: 'other' }], tags: [] } };
  const html = render.gitGraphRenderRefPills(commit, {});
  assert.equal((html.match(/data-gg-kind="branch"/g) || []).length, 1);
  assert.equal((html.match(/data-gg-kind="remote-branch"/g) || []).length, 1);
  assert.equal(html.includes('gg-pill-combined'), false);
});

test('gitGraphRenderRefPills: a ref name with a quote or angle bracket never breaks out of its attribute', () => {
  const commit = { hash: 'x', refs: { heads: ['a"onmouseover=alert(1)//<b'], remotes: [], tags: [] } };
  const html = render.gitGraphRenderRefPills(commit, {});
  // The hostile text may still appear as inert, already-escaped text content
  // (safe); what must never happen is the quote closing the attribute early
  // and opening a live one — which would show up as a *space* right before it.
  assert.doesNotMatch(html, /ref-name="[^"]*" onmouseover=/);
  assert.match(html, /data-gg-ref-name="a&quot;onmouseover=alert\(1\)\/\/&lt;b"/);
});

// A single payload exercising every character that matters in HTML (", ', <, >, &),
// through all three ref kinds pills render (local branch, remote branch, tag) —
// not just the local-branch case above.
const GG_HOSTILE_REF = `it"'s <b>&"onmouseover=alert(1)</b>`;
const GG_HOSTILE_REF_ESCAPED_ATTR = 'it&quot;&#39;s &lt;b&gt;&amp;&quot;onmouseover=alert(1)&lt;/b&gt;';

test('gitGraphRenderRefPills: a remote branch name with \', ", <, >, & never breaks out of its attributes', () => {
  const commit = { hash: 'x', refs: { heads: [], remotes: [{ remote: 'origin', name: GG_HOSTILE_REF }], tags: [] } };
  const html = render.gitGraphRenderRefPills(commit, {});
  assert.doesNotMatch(html, /data-gg-ref-name="[^"]*" onmouseover=/);
  assert.doesNotMatch(html, /<b>/);
  assert.match(html, new RegExp(`data-gg-ref-name="${GG_HOSTILE_REF_ESCAPED_ATTR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
});

test('gitGraphRenderRefPills: a tag name with \', ", <, >, & never breaks out of its attributes', () => {
  const commit = { hash: 'x', refs: { heads: [], remotes: [], tags: [GG_HOSTILE_REF] } };
  const html = render.gitGraphRenderRefPills(commit, {});
  assert.doesNotMatch(html, /data-gg-ref-name="[^"]*" onmouseover=/);
  assert.doesNotMatch(html, /<b>/);
  assert.match(html, new RegExp(`data-gg-kind="tag"[^>]*data-gg-ref-name="${GG_HOSTILE_REF_ESCAPED_ATTR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
});

test('a stash message with \', ", <, >, & is escaped as inert text, both in the row list and once its base-commit HTML entities pass back through it', () => {
  const project = { id: 'proj-stash-xss' };
  const state = view.gitGraphState(project.id);
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  state.rawCommits = [];
  state.stashes = [];
  state.uncommitted = null;
  state.rows = [{
    hash: 's0', shortHash: 's0', kind: 'stash', stashIndex: 0, parents: [],
    authorName: '', authorDate: '2024-01-01T00:00:00Z', commitDate: '2024-01-01T00:00:00Z',
    subject: GG_HOSTILE_REF, refs: { heads: [], remotes: [], tags: [] },
  }];
  state.layout = [{ lane: 0, colorIndex: 0, edges: [] }];
  const body = realBody();
  view.gitGraphPaint(project, state, body);
  // escapeHtml (text content) leaves quotes alone — only & < > need escaping
  // outside an attribute — so the quotes may reappear literally; what must
  // never reappear is a live '<b>' tag.
  assert.doesNotMatch(body.innerHTML, /<b>/);
  assert.match(body.innerHTML, /gg-subject">it"'s &lt;b&gt;&amp;"onmouseover=alert\(1\)&lt;\/b&gt;</);
});

test('gitGraphRowClasses: merge commits are muted by default, stashes/uncommitted never are', () => {
  const merge = render.gitGraphRowClasses({ kind: 'commit', parents: ['a', 'b'] }, { muteMergeCommits: true });
  assert.ok(merge.includes('gg-muted'));
  const stash = render.gitGraphRowClasses({ kind: 'stash', parents: ['a', 'b'] }, { muteMergeCommits: true });
  assert.equal(stash.includes('gg-muted'), false);
  const off = render.gitGraphRowClasses({ kind: 'commit', parents: ['a', 'b'] }, { muteMergeCommits: false });
  assert.equal(off.includes('gg-muted'), false);
});

test('gitGraphDiffStatHtml / gitGraphStatusBadge / gitGraphAccessibilityBadge', () => {
  assert.match(render.gitGraphDiffStatHtml({ insertions: 3, deletions: 1 }), /\+3/);
  assert.match(render.gitGraphDiffStatHtml({ insertions: 3, deletions: 1 }), /-1/);
  assert.equal(render.gitGraphDiffStatHtml({ insertions: 0, deletions: 0 }), '');
  assert.equal(render.gitGraphStatusBadge('renamed'), 'R');
  assert.equal(render.gitGraphStatusBadge('untracked'), 'U');
  assert.equal(render.gitGraphAccessibilityBadge('renamed'), 'R');
  assert.equal(render.gitGraphAccessibilityBadge('untracked'), 'U');
});

test('gitGraphPaletteColor escapes a hostile "Lane colours" entry before it reaches an SVG attribute', () => {
  const hostile = 'red" onmouseover="alert(1)';
  const color = render.gitGraphPaletteColor([hostile], 0);
  assert.doesNotMatch(color, /" onmouseover=/);
  assert.match(color, /&quot;/);
});

test('the Uncommitted Changes node and its line are grey, not the lane colour', () => {
  const rows = [
    { hash: '#uncommitted', kind: 'uncommitted', parents: ['head'] },
    { hash: 'head', kind: 'commit', parents: [] },
  ];
  const layout = [
    { lane: 0, colorIndex: 0, edges: [{ parentHash: 'head', toLane: 0 }] },
    { lane: 0, colorIndex: 0, edges: [] },
  ];
  const svg = render.gitGraphRenderGraphSvg(rows, layout, { palette: ['#00ff00'] });
  const grey = render.GG_UNCOMMITTED_COLOR;
  assert.match(svg, new RegExp(`<path [^>]*stroke="${grey}"`));
  assert.match(svg, new RegExp(`<circle [^>]*stroke="${grey}"[^>]*gg-node-uncommitted`));
  assert.match(svg, /<circle [^>]*fill="#00ff00"[^>]*gg-node-normal/, 'the commit below keeps its lane colour');
});

test('the Repository column is only there with several repositories, before the graph, each name in its color', () => {
  const { state, project } = ggMulti('proj-col-1');
  ggFill(state, {
    [GG_API]: { rawCommits: [ggCommit('a1', '2024-03-02T00:00:00Z')], headHash: 'a1' },
    [GG_WEB]: { rawCommits: [ggCommit('b1', '2024-03-01T00:00:00Z')], headHash: 'b1' },
  });
  const header = gitGraphHeaderHtml(state);
  assert.match(header, /data-col="select"><\/div><div class="gg-th" data-col="repo">Repository<span class="gg-col-resizer" data-col="repo"><\/span><\/div><div class="gg-th" data-col="graph"/);

  const html = gitGraphRowsHtml(project, state);
  const rows = html.split('data-row-index').slice(1);
  assert.equal(rows.length, 2);
  const colors = global.gitRepoColors(project, state.repositories);
  assert.match(rows[0], new RegExp(`gg-cell-repo" title="${GG_API}" style="--repo-color:${colors[GG_API]}">api</div>`));
  assert.match(rows[1], new RegExp(`gg-cell-repo" title="${GG_WEB}" style="--repo-color:${colors[GG_WEB]}">web</div>`));
  for (const row of rows) assert.ok(row.indexOf('gg-cell-select') < row.indexOf('gg-cell-repo') && row.indexOf('gg-cell-repo') < row.indexOf('gg-cell-graph'));
  assert.notEqual(colors[GG_API], colors[GG_WEB]);

  // One repository: no such column, in the header or in the rows.
  state.selectedRepos = [GG_API];
  assert.doesNotMatch(gitGraphHeaderHtml(state), /data-col="repo"|Repository/);
  const single = view.gitGraphState('proj-col-2');
  single.repositories = [{ path: GG_API, git: true }];
  single.selectedRepo = GG_API;
  single.rows = [ggCommit('a1', '2024-03-02T00:00:00Z')];
  single.layout = [{ lane: 0, colorIndex: 0, edges: [] }];
  assert.doesNotMatch(gitGraphRowsHtml(project, single), /gg-cell-repo/);
});

test('the Branches dropdown of several repositories has a section for each, with its own All and None', async () => {
  const { state, project } = ggMulti('proj-branches-multi');
  ggFill(state, {
    [GG_API]: { rawCommits: [ggCommit('a1', '2024-03-01T00:00:00Z')], refs: { heads: [{ name: 'main' }, { name: 'dev' }], remotes: [], tags: [] }, branchSelection: 'all' },
    [GG_WEB]: { rawCommits: [ggCommit('b1', '2024-03-01T00:00:00Z')], refs: { heads: [{ name: 'main' }, { name: 'ui' }], remotes: [], tags: [] }, branchSelection: ['ui'] },
  });
  state.showRemoteBranches = false;
  const patched = [];
  const asked = [];
  global.document = { addEventListener() {}, removeEventListener() {} };
  global.localStorage = { setItem() {}, getItem() { return null; } };
  global.window = {
    innerHeight: 900,
    api: {
      setGitGraphRepoConfig: (_id, folder, patch) => { patched.push([folder, patch]); return Promise.resolve({ ok: true, config: patch }); },
      getProjectGitGraph: (_id, folder, opts) => { asked.push([folder, opts.branches]); return Promise.resolve({ ok: true, commits: [], refs: ggNoRefs(), hasMore: false }); },
    },
  };
  // A real menu element (D2b: the dropdown is a live React root, drawn into an element; its style reads `--repo-color: #…;`).
  const menu = realBody();
  view.gitGraphOpenBranchesMenu(project, state, bodyWithMenu(menu), anchorStub());
  const html = menu.innerHTML;
  const colors = global.gitRepoColors(project, state.repositories);
  assert.match(html, new RegExp(`<div class="gg-branches-section" data-repo="${GG_API}" style="--repo-color: ?${colors[GG_API]};?">`));
  assert.match(html, /<span class="gg-branches-section-name" title="\/code\/web">web<\/span>/);
  assert.match(html, /data-name="ui" data-repo="\/code\/web"[^>]* checked/);
  assert.doesNotMatch(html, /data-name="ui"[^>]*data-repo="\/code\/api"/);
  assert.match(html, /data-section-act="none" data-repo="\/code\/api"/);

  // None in one section: that repository's saved branches and only it is read again.
  const noneButtons = [...menu.querySelectorAll('[data-section-act="none"]')];
  assert.ok(noneButtons.length > 0);
  view.gitGraphCommitSelections(project, state, fakeElement(), 'branches', [{ path: GG_API, next: [] }]);
  await flush();
  assert.deepEqual(state.slices.get(GG_API).branchSelection, []);
  assert.deepEqual(state.branchSelection, [], 'the primary\'s own field follows');
  assert.deepEqual(state.slices.get(GG_WEB).branchSelection, ['ui']);
  assert.deepEqual(patched, [[GG_API, { branchDropdownSelection: [] }]]);
  assert.deepEqual(asked, [[GG_API, []]], 'the other repository is not read again');
});
