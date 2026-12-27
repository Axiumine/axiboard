// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab: loading the graph, avatars, signatures, inline Markdown and comparing commits.
const srcPaths = require('../testing/paths');
const { fakeElement } = require('./helpers/git-graph-view-rig');
const { view, capturePopups } = require('./helpers/project-git-graph-view-load-world');
const { realBody } = require('../testing/git-graph/dom');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const render = require(srcPaths.file('src/renderer/views/git-graph/render.ts'));
const { gitGraphSingleCommitHeaderHtml } = require('../testing/git-graph/markup.tsx');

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
  assert.deepEqual(
    state.rawCommits.map((c) => c.hash),
    ['existing', 'more'],
  );
  assert.equal(state.skip, 2);
});

test("gitGraphLoadGraph's layout recompute forwards firstParentOnly to the layout function", async () => {
  const state = view.gitGraphState('proj-fpo-1');
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  state.firstParentOnly = true;
  const project = { id: 'proj-fpo-1' };
  const body = fakeElement();
  global.window = { api: { getProjectGitGraph: () => Promise.resolve({ ok: true, commits: [], refs: { heads: [], remotes: [], tags: [] }, hasMore: false }) } };
  let capturedOpts = null;
  global.computeGitGraphLayout = (rows, order, opts) => {
    capturedOpts = opts;
    return [];
  };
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

test("Load More preserves the table's scroll position; a fresh (reset) load does not", async () => {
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

test("gitGraphSignatureStatusBucket buckets git's %G? codes into good/bad/unknown/none", () => {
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
    view.gitGraphHandleRowClick({ project, state, body }, el, { ctrlKey: true });
    assert.equal(state.detailsData, null, 'the open record closes');
    assert.equal(state.selectedHash, null);
    assert.equal(capture.popups.length, 1);
    assert.deepEqual(capture.popups[0], {
      projectId: 'proj-cmp-1',
      repoPath: '/repo',
      hashes: ['older', 'newer'],
      labels: ['older12', 'newer12'],
      subjects: ['First change', 'Second change'],
    });
  } finally {
    capture.restore();
  }
});
