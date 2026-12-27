// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests tab: the files of a pull request and their diffs.
const srcPaths = require('../testing/paths');
const { loadContext, plain, HEAD, pr, REPO, FILES } = require('./helpers/project-pull-requests-view-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');

// --- Reading ---

function fakeApi(answers) {
  const calls = [];
  const api = {};
  for (const name of ['getPullRequests', 'getPullRequestsPage', 'getPullRequestFiles', 'runPullRequestAction']) {
    api[name] = async (...args) => {
      calls.push([name, ...plain(args)]);
      return typeof answers[name] === 'function' ? answers[name](...args) : answers[name];
    };
  }
  return { api, calls };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('every open one is read, then a first page of 10 when the filter asks for closed or merged ones', async () => {
  const { api, calls } = fakeApi({
    getPullRequests: { ok: true, remote: 'origin', remotes: [{ name: 'origin', host: 'github.com', slug: 'acme/widgets' }], repo: REPO, items: [pr(2)], totalCount: 1, truncated: false },
    getPullRequestsPage: (_id, _path, opts) => ({ ok: true, items: [pr(opts.after ? 1 : 3, { state: 'MERGED' })], totalCount: 12, hasNextPage: !opts.after, endCursor: opts.after ? null : 'c1' }),
  });
  const ctx = loadContext(api);
  const state = ctx.prTabState('p1');
  state.filter = ['open', 'draft', 'merged'];
  await ctx.prLoad({ id: 'p1' }, state, '/code/widgets');
  await tick();
  const data = state.repos.get('/code/widgets');
  assert.equal(data.remote, 'origin');
  assert.deepEqual(calls, [
    ['getPullRequests', 'p1', '/code/widgets', {}],
    ['getPullRequestsPage', 'p1', '/code/widgets', { remote: 'origin', states: ['MERGED'], first: 10 }],
  ]);
  assert.equal(data.page.items.length, 1);

  await ctx.prLoadPage({ id: 'p1' }, state, '/code/widgets', { more: true });
  assert.deepEqual(calls.at(-1), ['getPullRequestsPage', 'p1', '/code/widgets', { remote: 'origin', states: ['MERGED'], first: 10, after: 'c1' }]);
  assert.deepEqual(plain(data.page.items.map((p) => p.number)), [3, 1]);
  assert.equal(data.page.hasNextPage, false);

  // Reading again (after an action) reads as many as were read: 2, so a first page of 10.
  await ctx.prLoad({ id: 'p1' }, state, '/code/widgets', { quiet: true });
  await tick();
  assert.deepEqual(calls.at(-1), ['getPullRequestsPage', 'p1', '/code/widgets', { remote: 'origin', states: ['MERGED'], first: 10 }]);
});

test('a failed read keeps what was on screen when it was only a refresh', async () => {
  let fail = false;
  const { api } = fakeApi({
    getPullRequests: () => (fail ? { error: 'Sign in to GitHub', code: 'gh-auth' } : { ok: true, remote: 'origin', remotes: [], repo: REPO, items: [pr(2)], totalCount: 1 }),
  });
  const ctx = loadContext(api);
  const state = ctx.prTabState('p1');
  await ctx.prLoad({ id: 'p1' }, state, '/r');
  fail = true;
  assert.equal(await ctx.prLoad({ id: 'p1' }, state, '/r', { quiet: true }), false);
  const data = state.repos.get('/r');
  assert.equal(data.open.items.length, 1);
  assert.equal(data.errorCode, 'gh-auth');
  await ctx.prLoad({ id: 'p1' }, state, '/r');
  assert.equal(data.open, null);
  assert.match(ctx.prErrorHtml(data), /Sign in to GitHub/);
});

test('an answer for a remote no longer chosen is dropped', async () => {
  let release;
  const { api } = fakeApi({
    getPullRequests: (_id, _path, opts) =>
      opts.remote === 'upstream'
        ? { ok: true, remote: 'upstream', remotes: [], repo: REPO, items: [pr(9)], totalCount: 1 }
        : new Promise((resolve) => {
            release = () => resolve({ ok: true, remote: 'origin', remotes: [], repo: REPO, items: [pr(1)], totalCount: 1 });
          }),
  });
  const ctx = loadContext(api);
  const state = ctx.prTabState('p1');
  const first = ctx.prLoad({ id: 'p1' }, state, '/r');
  await tick();
  // The user picks another remote meanwhile (prWireRemote).
  state.repos.set('/r', ctx.prRepoData('upstream'));
  await ctx.prLoad({ id: 'p1' }, state, '/r');
  release();
  await first;
  assert.deepEqual(plain(state.repos.get('/r').open.items.map((p) => p.number)), [9]);
});

test('a chosen remote is remembered per project and repository', () => {
  const ctx = loadContext();
  ctx.prSaveRemote('p1', '/r', 'upstream');
  assert.equal(ctx.prSavedRemote('p1', '/r'), 'upstream');
  assert.equal(ctx.prSavedRemote('p1', '/other'), null);
  assert.equal(ctx.prRepoState('p1', ctx.prTabState('p1'), '/r').remote, 'upstream');
});

test('files are kept per head commit, and none opens its diff by itself', async () => {
  const { api, calls } = fakeApi({
    getPullRequestFiles: { ok: true, files: [{ path: 'a.js', status: 'modified', insertions: 1, deletions: 0, patch: '@@ -0,0 +1 @@\n+a' }], truncated: false },
  });
  const ctx = loadContext(api);
  const state = ctx.prTabState('p1');
  const data = ctx.prRepoState('p1', state, '/r');
  data.remote = 'origin';
  await ctx.prLoadFiles({ id: 'p1' }, state, '/r', pr(4));
  assert.deepEqual(calls, [['getPullRequestFiles', 'p1', '/r', { remote: 'origin', number: 4 }]]);
  assert.equal(data.openFiles.has(`4@${HEAD}`), false);
  assert.equal(data.files.get(`4@${HEAD}`).files.length, 1);
});

test('the title: a pencil beside it when GitHub lets this account change it, a field and Save while it is edited', () => {
  const ctx = loadContext();
  assert.doesNotMatch(ctx.prRowHtml(pr(4), { repo: REPO }), /data-act="title-edit"/);
  const editable = ctx.prRowHtml(pr(4, { viewerCanUpdate: true }), { repo: REPO });
  // The row is React's markup: the pencil's class comes before its type (adapted from type="button" class=…).
  assert.match(editable, /<span class="pr-title">Change 4<\/span><button class="pr-title-pencil" type="button" data-act="title-edit" title="Edit title" aria-label="Edit the title of #4"><svg data-icon="pencil">/);

  const editing = ctx.prRowHtml(pr(4, { viewerCanUpdate: true }), { repo: REPO, titleEdit: { text: 'A "new" <title>', busy: false, error: '' } });
  assert.doesNotMatch(editing, /class="pr-title"|data-act="title-edit"/);
  // React's markup: value after the other attributes, maxLength as React spells it (adapted; HTML reads it case-blind).
  assert.match(editing, /<input type="text" class="pr-title-input" maxlength="256"[^>]* value="A &quot;new&quot; &lt;title&gt;"/i);
  assert.match(editing, /data-act="title-save"><svg data-icon="check"><\/svg><span>Save<\/span>/);
  assert.match(editing, /title="Enter saves, Esc cancels"/);

  const busy = ctx.prTitleEditHtml(pr(4), { text: 'x', busy: true, error: '' });
  assert.match(busy, /class="pr-title-input"[^>]* disabled/);
  assert.match(busy, /data-act="title-save" disabled=""><span class="gg-dialog-spinner"/);
  assert.match(ctx.prTitleEditHtml(pr(4), { text: '', busy: false, error: 'A title cannot be empty.' }), /<span class="pr-title-error" role="alert">A title cannot be empty\.<\/span>/);

  const data = ctx.prRepoData();
  assert.equal(ctx.prTitleEditOf(data, pr(4)), null);
  data.titleEdit = { number: 4, busy: false, error: '' };
  assert.equal(ctx.prTitleEditOf(data, pr(5)), null);
  assert.equal(ctx.prTitleEditOf(data, pr(4)).text, 'Change 4');
  data.drafts.set('title:4', 'Draft title');
  assert.equal(ctx.prTitleEditOf(data, pr(4)).text, 'Draft title');
});

test("a pull request's files can be marked as viewed, as on GitHub", () => {
  const ctx = loadContext();
  const html = ctx.prFilesHtml(FILES, { viewed: { 'src/app.js': 'VIEWED', 'logo.png': 'DISMISSED' } });
  assert.match(html, /<div class="pr-file-line">\s*<button type="button" class="pr-file tree is-viewed" data-file="0"/);
  assert.match(html, /<input type="checkbox" data-viewed="0" checked>/);
  assert.match(html, /class="pr-viewed is-dismissed" title="Changed since you viewed it"><input type="checkbox" data-viewed="\d">/);
  assert.match(html, /<span class="pr-viewed-count">1 of 4 viewed<\/span>/);
  // A commit's files have no Viewed boxes.
  assert.doesNotMatch(ctx.prFilesHtml(FILES), /pr-viewed|pr-file-line/);
});

// --- Search, People and the footer they change ---

function viewState(extra = {}) {
  return { filter: ['open', 'draft'], people: [], search: '', repos: new Map(), ...extra };
}

function listData(ctx, items, texts = []) {
  const data = ctx.prRepoData();
  data.open = { repo: REPO, items, totalCount: items.length, truncated: false };
  for (const t of texts) data.texts.map.set(t.number, t);
  return data;
}

const texts = (number, extra = {}) => ({ number, updatedAt: null, body: '', comments: [], files: [], truncated: false, ...extra });

test('People shows the pull requests of the authors chosen; none chosen is everyone', () => {
  const ctx = loadContext();
  const data = listData(ctx, [pr(3, { author: 'bob' }), pr(2, { author: 'alice' }), pr(1, { author: 'bob' })]);
  assert.deepEqual(plain(ctx.prShownView(data, viewState()).items.map((p) => p.number)), [3, 2, 1]);
  const view = ctx.prShownView(data, viewState({ people: ['bob'] }));
  assert.deepEqual(plain(view.items.map((p) => p.number)), [3, 1]);
  assert.equal(view.narrowed, true);
  const html = ctx.prListHtml(data, ['open'], new Date('2026-04-01T00:00:00Z'), ctx.prShownView(data, viewState({ people: ['carol'] })));
  assert.match(html, /No open pull requests by carol/);
});

test('the search shows what matches, marks the title, says where else it found the words and how far it has read', () => {
  const ctx = loadContext();
  const items = [pr(3, { title: 'Add the login page' }), pr(2, { title: 'Rework sessions' }), pr(1, { title: 'Docs' })];
  const data = listData(ctx, items, [texts(2, { files: ['db/002_sessions.sql'], comments: ['see the login flow'] })]);
  const view = ctx.prShownView(data, viewState({ search: 'login' }));
  // 3 by its title, 2 by a comment; 1 waits for its texts.
  assert.deepEqual(plain(view.items.map((p) => p.number)), [3, 2]);
  assert.equal(view.read, 1);
  assert.equal(view.unread, 2);
  const html = ctx.prListHtml(data, ['open'], new Date('2026-04-01T00:00:00Z'), view);
  assert.match(html, /Add the <mark class="pr-hit">login<\/mark> page/);
  assert.match(html, /Found in 1 comment/);
  assert.match(html, /Searching descriptions, comments and files: 1 of 3 read/);
  const files = ctx.prShownView(data, viewState({ search: '*.sql' }));
  assert.deepEqual(plain(files.items.map((p) => p.number)), [2]);
  assert.match(ctx.prListHtml(data, ['open'], new Date(), files), /title="Files: db\/002_sessions\.sql">Found in 1 file/);
});

test('once everything is read, the search says how many match, or that none does', () => {
  const ctx = loadContext();
  const data = listData(ctx, [pr(2, { title: 'Two' }), pr(1, { title: 'One' })], [texts(2, { body: 'about caching' }), texts(1)]);
  const view = ctx.prShownView(data, viewState({ search: 'caching' }));
  assert.match(ctx.prListHtml(data, ['open'], new Date(), view), /1 of 2 pull requests match/);
  const none = ctx.prListHtml(data, ['open'], new Date(), ctx.prShownView(data, viewState({ search: 'nothing' })));
  assert.match(none, /No open pull requests matching “nothing”/);
  data.texts.failed.add(1);
  data.texts.map.delete(1);
  data.texts.error = 'HTTP 502';
  const failed = ctx.prListHtml(data, ['open'], new Date(), ctx.prShownView(data, viewState({ search: 'caching' })));
  assert.match(failed, /1 pull request could not be searched: HTTP 502/);
  assert.match(failed, /data-act="texts-retry"/);
});

test('with the search or People on, closed and merged ones are read 100 at a time and the footer counts what was read', () => {
  const ctx = loadContext();
  const data = listData(ctx, [pr(9)]);
  data.page = { ...ctx.prEmptyPage('MERGED'), items: [pr(4, { state: 'MERGED' })], totalCount: 40, hasNextPage: true, endCursor: 'c', loaded: true };
  assert.match(ctx.prFooterHtml(data, ['merged']), /1 of 40 merged shown[\s\S]*Load 10 more/);
  assert.match(ctx.prFooterHtml(data, ['merged'], { narrowed: true }), /1 of 40 merged read[\s\S]*Load 100 more/);
});

test('the search reads the texts it needs, 20 pull requests a request and two requests at once', async () => {
  const asked = [];
  const answers = [];
  const api = {
    getPullRequestTexts: (projectId, repoPath, opts) =>
      new Promise((resolve) => {
        asked.push(opts.numbers);
        answers.push(() => resolve({ ok: true, items: opts.numbers.map((n) => texts(n, { body: `body ${n}` })) }));
      }),
  };
  const ctx = loadContext(api);
  const project = { id: 'p1' };
  const items = Array.from({ length: 45 }, (_, i) => pr(i + 1, { title: `Change ${i + 1}` }));
  const state = viewState({ search: 'body' });
  const data = listData(ctx, items);
  state.repos.set('/code/widgets', data);
  ctx.prSearchEnsure(project, state, '/code/widgets', ctx.prShownView(data, state));
  assert.equal(asked.length, 2);
  assert.deepEqual(
    asked.map((a) => a.length),
    [20, 20],
  );
  // Newest first, as the list shows them.
  assert.equal(asked[0][0], 45);
  // Asking again while they run asks for nothing more.
  ctx.prSearchEnsure(project, state, '/code/widgets', ctx.prShownView(data, state));
  assert.equal(asked.length, 2);
  answers.forEach((answer) => answer());
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(data.texts.map.size, 40);
  assert.equal(data.texts.running, 0);
  // The last 5 come with the next ask (a repaint makes it).
  ctx.prSearchEnsure(project, state, '/code/widgets', ctx.prShownView(data, state));
  assert.deepEqual(asked[2].length, 5);
});

// --- Diffs GitHub does not give ---

/**
 * The files (PrFiles, files.tsx) mounted in a jsdom page, as the view mounts them. The modules read `document` at call time:
 * the test's is a real one for as long as `run` takes.
 */
async function withFilesPage(ctx, entry, props, run) {
  const { JSDOM } = require('jsdom');
  const React = require('react');
  const { flushSync } = require('react-dom');
  const { createRoot } = require('react-dom/client');
  const { PrFiles } = require(srcPaths.file('src/renderer/views/pull-requests/files.tsx'));
  const page = new JSDOM('<!doctype html><body><div id="slot"></div></body>').window;
  const own = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { value: page.document, configurable: true, writable: true, enumerable: true });
  const slot = page.document.getElementById('slot');
  const root = createRoot(slot);
  let paints = 0;
  // Painted again, as the view paints the detail again: new nodes.
  const paint = () => flushSync(() => root.render(React.createElement(PrFiles, { key: `paint-${paints++}`, entry, view: 'tree', ...props })));
  try {
    paint();
    // A click is a person's: React paints what it changed before the next one.
    const click = async (el) => {
      el.click();
      await tick();
    };
    await run({ slot, paint, click, diff: (index) => slot.querySelector(`[data-diff="${index}"]`), file: (index) => slot.querySelector(`[data-file="${index}"]`) });
  } finally {
    flushSync(() => root.unmount());
    if (own) Object.defineProperty(globalThis, 'document', own);
  }
}

const NO_PATCH = () => ({
  files: [
    { path: 'prompts/system.txt', oldPath: null, status: 'modified', insertions: 0, deletions: 0, patch: null },
    { path: 'src/app.js', oldPath: null, status: 'modified', insertions: 1, deletions: 1, patch: '@@ -1 +1 @@\n-a\n+b' },
  ],
});

test('a file GitHub gave no patch for shows the diff read for it, or why there is none', () => {
  const ctx = loadContext();
  const file = (textDiff) => ({ path: 'p.txt', status: 'modified', insertions: 0, deletions: 0, patch: null, textDiff });
  assert.equal(ctx.prNeedsTextDiff(FILES.files[0]), false, 'GitHub gave its patch');
  assert.equal(ctx.prNeedsTextDiff(FILES.files[1]), false, 'only renamed');
  assert.equal(ctx.prNeedsTextDiff(FILES.files[2]), true);
  assert.equal(ctx.prNeedsTextDiff(FILES.files[3]), false, 'too large');
  assert.match(ctx.prPatchHtml(file(undefined)), /A binary file, or a diff GitHub does not show/);
  assert.match(ctx.prPatchHtml(file({ loading: true })), /git-loading-dot.*Reading the file from GitHub/);
  assert.match(ctx.prPatchHtml(file({ ok: true, patch: '@@ -1 +1 @@\n-a␀\n+b␀' })), /<pre class="git-diff">.*␀/s);
  assert.match(ctx.prPatchHtml(file({ ok: true, binary: true })), />A binary file\.</);
  assert.match(ctx.prPatchHtml(file({ ok: true, tooLarge: true })), /This file is too large/);
  assert.match(ctx.prPatchHtml(file({ ok: true, patch: '' })), /Its text did not change/);
  assert.match(ctx.prPatchHtml(file({ error: 'HTTP <502>' })), /is-error.*HTTP &lt;502&gt;.*data-act="diff-retry"/s);
});

test('it reads that diff when the file opens, once, and paints it when it comes', async () => {
  const ctx = loadContext();
  const entry = NO_PATCH();
  const asked = [];
  let answer = null;
  const loadDiff = (f) => {
    asked.push(f.path);
    return new Promise((resolve) => {
      answer = resolve;
    });
  };
  const openPaths = new Set();
  const live = { loadDiff, repaint() {}, retry() {}, onView() {} };
  await withFilesPage(ctx, entry, { open: openPaths, closedFolders: new Set(), live }, async ({ slot, paint, click, diff, file }) => {
    assert.deepEqual(asked, [], 'nothing is read before a file opens');
    await click(file(0));
    assert.deepEqual(asked, ['prompts/system.txt']);
    assert.match(diff(0).innerHTML, /Reading the file from GitHub/);
    answer({ ok: true, patch: '@@ -1 +1 @@\n-x␀\n+y␀' });
    await tick();
    assert.match(diff(0).innerHTML, /<pre class="git-diff">/);
    // Closed and opened again, or the files painted again: it is not read again.
    await click(file(0));
    await click(file(0));
    paint();
    assert.match(slot.innerHTML, /data-diff="0"><pre class="git-diff">/);
    // A file GitHub gave its patch for is never read.
    await click(file(1));
    assert.deepEqual(asked, ['prompts/system.txt']);
  });
});

test('Expand all reads the diffs of the files it opens; one that failed says why and reads again on Retry', async () => {
  const ctx = loadContext();
  const entry = NO_PATCH();
  const answers = [{ error: 'HTTP 502' }, { ok: true, binary: true }];
  let asked = 0;
  const loadDiff = async () => answers[asked++];
  const live = { loadDiff, repaint() {}, retry() {}, onView() {} };
  const openPaths = new Set(['prompts/system.txt', 'src/app.js']);
  await withFilesPage(ctx, entry, { open: openPaths, closedFolders: new Set(), live }, async ({ click, diff }) => {
    assert.equal(asked, 1);
    assert.match(diff(0).innerHTML, /Reading the file from GitHub/);
    await tick();
    assert.match(diff(0).innerHTML, /HTTP 502/);
    await click(diff(0).querySelector('[data-act="diff-retry"]'));
    await tick();
    assert.equal(asked, 2);
    assert.match(diff(0).innerHTML, />A binary file\.</);
  });
});

test('at most three of those diffs are read at once', async () => {
  const ctx = loadContext();
  let running = 0;
  let most = 0;
  const ends = [];
  const read = () =>
    new Promise((resolve) => {
      running++;
      most = Math.max(most, running);
      ends.push(() => {
        running--;
        resolve({ ok: true });
      });
    });
  const all = Array.from({ length: 7 }, () => ctx.prReadTextDiff(read));
  await tick();
  assert.equal(ends.length, 3);
  let done = 0;
  while (ends.length) {
    ends.shift()();
    done++;
    await tick();
  }
  assert.equal((await Promise.all(all)).length, 7);
  assert.equal(done, 7);
  assert.equal(most, 3);
});
