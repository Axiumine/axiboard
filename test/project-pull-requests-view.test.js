// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests view's pure parts (list, filter, rows, menus, files,
// dialogs) and how it reads: src/renderer/views/pull-requests/tab.tsx (and
// search.ts), loaded fresh for each vm context given the renderer's globals
// (testing/pull-requests-vm.js). Without a document nothing is painted,
// which leaves the reading to be checked through a fake window.api.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { loadContext, plain, HEAD, pr, REPO, FILES } = require('./helpers/project-pull-requests-view-rig');

// --- The list and its filter ---

test('a pull request is open, draft, closed or merged, and the filter shows those it names', () => {
  const ctx = loadContext();
  assert.equal(ctx.prStatus(pr(1)), 'open');
  assert.equal(ctx.prStatus(pr(1, { isDraft: true })), 'draft');
  assert.equal(ctx.prStatus(pr(1, { state: 'CLOSED' })), 'closed');
  assert.equal(ctx.prStatus(pr(1, { state: 'MERGED' })), 'merged');
  // A const of the file is not a property of the context: read it in there.
  const defaults = vm.runInContext('PR_DEFAULT_FILTER', ctx);
  assert.deepEqual(plain(defaults), ['open', 'draft']);
  assert.equal(ctx.prVisible(pr(1, { isDraft: true }), defaults), true);
  assert.equal(ctx.prVisible(pr(1, { state: 'MERGED' }), defaults), false);
  assert.deepEqual(plain(ctx.prPageStates(['open', 'draft'])), []);
  assert.deepEqual(plain(ctx.prPageStates(['merged', 'open', 'closed'])), ['CLOSED', 'MERGED']);
});

test('the open ones and the pages read so far make one list, newest first', () => {
  const ctx = loadContext();
  const open = [pr(3), pr(9, { isDraft: true }), pr(1)];
  const page = [pr(7, { state: 'MERGED' }), pr(5, { state: 'CLOSED' }), pr(3)];
  assert.deepEqual(plain(ctx.prMergeLists(open, page, ['open', 'draft', 'closed', 'merged']).map((p) => p.number)), [9, 7, 5, 3, 1]);
  assert.deepEqual(plain(ctx.prMergeLists(open, page, ['open']).map((p) => p.number)), [3, 1]);
  assert.deepEqual(plain(ctx.prMergeLists(open, page, ['merged']).map((p) => p.number)), [7]);
});

test('the filter keeps at least one choice, in a fixed order, and says what it shows', () => {
  const ctx = loadContext();
  let filter = ['open', 'draft'];
  assert.equal(ctx.prFilterLabel(filter), 'Open, Draft');
  assert.equal(ctx.prIsDefaultFilter(filter), true);
  filter = ctx.prToggleFilter(filter, 'merged');
  filter = ctx.prToggleFilter(filter, 'closed');
  assert.deepEqual(plain(filter), ['open', 'draft', 'closed', 'merged']);
  assert.equal(ctx.prFilterLabel(filter), 'All');
  filter = ctx.prToggleFilter(ctx.prToggleFilter(ctx.prToggleFilter(filter, 'open'), 'draft'), 'closed');
  assert.deepEqual(plain(filter), ['merged']);
  assert.deepEqual(plain(ctx.prToggleFilter(filter, 'merged')), ['merged'], 'the last one stays');
  assert.deepEqual(plain(ctx.prToggleFilter(filter, 'nonsense')), ['merged']);
  assert.equal(ctx.prEmptyText(['open', 'draft']), 'No open or draft pull requests');
  assert.equal(ctx.prEmptyText(['open', 'closed', 'merged']), 'No open, closed or merged pull requests');
});

// --- Rows, Merge and the "…" menu ---

test('Merge is on only for an open pull request that may be merged, and says why not', () => {
  const ctx = loadContext();
  assert.equal(ctx.prMergeBlock(pr(1), REPO), null);
  assert.match(ctx.prMergeBlock(pr(1, { isDraft: true }), REPO), /ready for review/);
  assert.match(ctx.prMergeBlock(pr(1, { mergeable: 'CONFLICTING' }), REPO), /conflicts with main/);
  assert.match(ctx.prMergeBlock(pr(1), { ...REPO, canWrite: false }), /cannot merge/);
  assert.match(ctx.prMergeBlock(pr(1), { ...REPO, mergeMethods: [] }), /no merge method/);

  const open = ctx.prRowHtml(pr(4), { repo: REPO });
  assert.match(open, /data-act="merge">/);
  assert.match(open, /data-act="more"/);
  assert.match(open, /#4/);
  assert.match(open, /feature-4 → main/);
  assert.match(open, /aria-expanded="false"/);
  assert.match(open, /class="pr-detail" data-detail="4" hidden/);

  const draft = ctx.prRowHtml(pr(4, { isDraft: true }), { repo: REPO, expanded: true });
  assert.match(draft, /class="pr-merge-wrap" title="A draft cannot be merged\. Mark it ready for review first\."/);
  assert.match(draft, /data-act="merge" disabled/);
  assert.match(draft, /pr-badge--draft/);
  assert.match(draft, /aria-expanded="true"/);

  // No Merge once closed or merged; a closed one keeps "…" for Reopen, a merged one has none.
  const closed = ctx.prRowHtml(pr(4, { state: 'CLOSED' }), { repo: REPO });
  assert.doesNotMatch(closed, /data-act="merge"/);
  assert.match(closed, /data-act="more"/);
  assert.doesNotMatch(ctx.prRowHtml(pr(4, { state: 'MERGED' }), { repo: REPO }), /data-act="merge"|data-act="more"/);
});

test('before Merge, four icons copy the address and open the page here, in a window or in the browser, closed and merged ones too', () => {
  const ctx = loadContext();
  const url = 'https://github.com/acme/widgets/pull/4';
  const open = ctx.prRowHtml(pr(4, { url }), { repo: REPO });
  const acts = [...open.matchAll(/data-act="(copy-url|view|window|browser|merge|more)"/g)].map((m) => m[1]);
  assert.deepEqual(acts, ['copy-url', 'view', 'window', 'browser', 'merge', 'more']);
  assert.ok(open.includes(`data-act="copy-url" title="Copy the address: ${url}" aria-label="Copy the address: ${url} (#4)"><svg data-icon="link">`), open);
  assert.match(open, /data-act="view" title="Open here" aria-label="Open here \(#4\)"><svg data-icon="panel">/);
  assert.match(open, /data-act="window" title="Open in a window of its own" aria-label="Open in a window of its own \(#4\)"><svg data-icon="popOut">/);
  assert.match(open, /data-act="browser" title="Open in the browser" aria-label="Open in the browser \(#4\)"><svg data-icon="globe">/);
  for (const [state, acts] of [
    ['CLOSED', ['copy-url', 'view', 'window', 'browser', 'more']],
    ['MERGED', ['copy-url', 'view', 'window', 'browser']],
  ]) {
    const done = ctx.prRowHtml(pr(4, { url, state }), { repo: REPO });
    assert.deepEqual(
      [...done.matchAll(/data-act="(copy-url|view|window|browser|merge|more)"/g)].map((m) => m[1]),
      acts,
      state,
    );
  }
  // No web address from gh, or not a web one: no icons.
  assert.doesNotMatch(ctx.prRowHtml(pr(4), { repo: REPO }), /pr-link-tools|data-act="browser"/);
  assert.equal(ctx.prWebUrl({ url: 'javascript:alert(1)' }), null);
  assert.equal(ctx.prWebUrl({ url }), url);
  // Over plain http the page does not show inside the app: copy and the browser only.
  const plainHttp = ctx.prLinkToolsHtml(pr(4, { url: 'http://git.example.com/acme/widgets/pull/4' }));
  assert.deepEqual(
    [...plainHttp.matchAll(/data-act="([a-z-]+)"/g)].map((m) => m[1]),
    ['copy-url', 'browser'],
  );
  assert.equal(ctx.prWebTitle(pr(4, { url })), '#4 Change 4');
});

test("a row's badges: conflicts, the review and the checks", () => {
  const ctx = loadContext();
  const html = ctx.prBadgesHtml(pr(1, { mergeable: 'CONFLICTING', reviewDecision: 'APPROVED', checks: 'FAILURE' }));
  assert.deepEqual(
    [...html.matchAll(/pr-badge--([\w-]+)">([^<]+)/g)].map((m) => [m[1], m[2]]),
    [
      ['conflict', 'Conflicts'],
      ['approved', 'Approved'],
      ['checks-fail', 'Checks failed'],
    ],
  );
  assert.equal(ctx.prBadgesHtml(pr(1, { state: 'MERGED', checks: 'FAILURE' })), '');
});

test('the "…" menu: Convert to draft or Ready for review, Change base, then Close; Reopen on a closed one', () => {
  const calls = [];
  const ctx = loadContext();
  const actions = { draft: () => calls.push('draft'), ready: () => calls.push('ready'), close: () => calls.push('close'), base: () => calls.push('base'), reopen: () => calls.push('reopen') };
  const open = ctx.prRowMenuItems(pr(1), REPO, actions);
  const marks = (i) => `${i.danger ? ' (danger)' : ''}${i.disabled ? ' (off)' : ''}`;
  assert.deepEqual(plain(open.map((i) => (i.sep ? '—' : i.label + marks(i)))), ['Convert to draft…', 'Change base…', '—', 'Close pull request… (danger)']);
  const draft = ctx.prRowMenuItems(pr(1, { isDraft: true }), REPO, actions);
  assert.equal(draft[0].label, 'Ready for review…');
  open[0].onClick();
  draft[0].onClick();
  open[1].onClick();
  open[3].onClick();
  const closed = ctx.prRowMenuItems(pr(1, { state: 'CLOSED' }), REPO, actions);
  assert.deepEqual(plain(closed.map((i) => i.label)), ['Reopen pull request…']);
  closed[0].onClick();
  assert.deepEqual(calls, ['draft', 'ready', 'base', 'close', 'reopen']);
  // GitHub's own word on reopening counts even without the right to write.
  assert.equal(ctx.prRowMenuItems(pr(1, { state: 'CLOSED' }), { ...REPO, canWrite: false }, actions)[0].disabled, true);
  assert.equal(ctx.prRowMenuItems(pr(1, { state: 'CLOSED', viewerCanReopen: true }), { ...REPO, canWrite: false }, actions)[0].disabled, false);
  assert.deepEqual(plain(ctx.prRowMenuItems(pr(1, { state: 'MERGED' }), REPO, actions)), []);
  // Neither the author nor allowed to write: the items are there but off.
  const reader = ctx.prRowMenuItems(pr(1), { ...REPO, canWrite: false }, actions);
  assert.ok(reader.filter((i) => !i.sep).every((i) => i.disabled));
  assert.ok(
    ctx
      .prRowMenuItems(pr(1, { viewerDidAuthor: true }), { ...REPO, canWrite: false }, actions)
      .filter((i) => !i.sep)
      .every((i) => !i.disabled),
  );
});

test('the list: rows, an empty line, and "Load 10 more" while closed or merged ones are left', () => {
  const ctx = loadContext();
  const data = ctx.prRepoData();
  data.open = { repo: REPO, items: [pr(2), pr(1, { isDraft: true })], totalCount: 2, truncated: false };
  let html = ctx.prListHtml(data, ['open', 'draft']);
  assert.deepEqual(
    [...html.matchAll(/data-pr="(\d+)"/g)].map((m) => m[1]),
    ['2', '1'],
  );
  assert.doesNotMatch(html, /pr-footer/);

  html = ctx.prListHtml(data, ['merged']);
  assert.match(html, /Reading merged pull requests…/);
  assert.doesNotMatch(html, /git-empty-state/, 'no "nothing here" while the first page is on its way');

  Object.assign(data.page, { key: 'MERGED', loaded: true, items: [pr(5, { state: 'MERGED' })], totalCount: 23, hasNextPage: true, endCursor: 'c1' });
  html = ctx.prListHtml(data, ['open', 'merged']);
  assert.deepEqual(
    [...html.matchAll(/data-pr="(\d+)"/g)].map((m) => m[1]),
    ['5', '2'],
  );
  assert.match(html, /1 of 23 merged shown/);
  assert.match(html, /data-act="page-more">Load 10 more</);
  data.page.loading = true;
  // React writes a boolean attribute as disabled="" (adapted from `disabled>`).
  assert.match(ctx.prListHtml(data, ['merged']), /data-act="page-more" disabled="">Loading…</);
  Object.assign(data.page, { loading: false, hasNextPage: false, totalCount: 1 });
  assert.doesNotMatch(ctx.prListHtml(data, ['merged']), /page-more/);

  data.open.items = [];
  assert.match(ctx.prListHtml(data, ['open', 'draft']), /No open or draft pull requests/);
  data.open.truncated = true;
  assert.match(ctx.prListHtml(data, ['open']), /newest 1000 open pull requests/);
});

test("a pull request's files open as a tree, every diff closed", () => {
  const ctx = loadContext();
  assert.equal(ctx.prFileView(), 'tree');
  const html = ctx.prFilesHtml(FILES);
  assert.match(html, /4 files changed/);
  assert.match(html, /\+11<\/span> <span class="pr-del">−10/);
  assert.match(html, /<div class="pr-files is-tree">/);
  // Folders first, with how many files they hold, then the files at the top.
  const order = [...html.matchAll(/data-folder="([^"]+)"|data-file="(\d)"/g)].map((m) => (m[1] ? `dir:${m[1]}` : FILES.files[Number(m[2])].path));
  assert.deepEqual(order, ['dir:src', 'src/app.js', 'src/new.js', 'big.json', 'logo.png']);
  assert.match(html, /class="pr-folder" data-folder="src" aria-expanded="true" style="--depth:0"/);
  assert.match(html, /<span class="pr-folder-count">2<\/span>/);
  assert.match(html, /class="pr-file tree" data-file="0" aria-expanded="false" style="--depth:1"/);
  assert.equal((html.match(/aria-expanded="true"/g) || []).length, 1, 'only the folder is open');
  assert.equal((html.match(/<div class="pr-file-diff" data-diff="\d" hidden><\/div>/g) || []).length, 4);
  // In the tree the folder says where a file is; a rename still says where from.
  assert.doesNotMatch(html, /<span class="pr-file-dir">src</);
  assert.match(html, /from src\/old\.js/);
});

test("the files' tools are four icons, named in their tooltips: Expand all, Collapse all, Tree and List", () => {
  const ctx = loadContext();
  const tools = ctx.prFilesToolsHtml('tree');
  const buttons = [...tools.matchAll(/<button[^>]*data-act="([\w-]+)"([^>]*)title="([^"]+)" aria-label="([^"]+)"[^>]*>(.*?)<\/button>/g)].map((m) => ({
    act: m[1],
    // The view, when the button has one, is the attribute right after its act.
    view: /^ data-view="(\w+)"/.exec(m[2])?.[1] ?? null,
    title: m[3],
    label: m[4],
    icon: /data-icon="(\w+)"/.exec(m[5])?.[1],
    text: m[5].replace(/<svg[^>]*><\/svg>/g, '').trim(),
  }));
  assert.deepEqual(plain(buttons), [
    { act: 'files-expand-all', view: null, title: 'Expand all', label: 'Expand all', icon: 'expandAll', text: '' },
    { act: 'files-collapse-all', view: null, title: 'Collapse all', label: 'Collapse all', icon: 'collapseAll', text: '' },
    { act: 'files-view', view: 'tree', title: 'View as tree', label: 'View as tree', icon: 'tree', text: '' },
    { act: 'files-view', view: 'list', title: 'View as list', label: 'View as list', icon: 'list', text: '' },
  ]);
  assert.match(tools, /class="git-view-btn on" data-act="files-view" data-view="tree"[^>]*aria-pressed="true"/);
  assert.match(ctx.prFilesToolsHtml('list'), /class="git-view-btn on" data-act="files-view" data-view="list"/);
  assert.doesNotMatch(tools, /Open all|Close all/);
});

test('as a list, each file says its folder; an open file shows its diff, or why there is none', () => {
  const ctx = loadContext();
  const html = ctx.prFilesHtml(FILES, { view: 'list', open: new Set(['src/app.js']) });
  assert.doesNotMatch(html, /pr-folder|is-tree|pr-file tree/);
  assert.match(html, /<span class="pr-file-dir">src <span class="pr-file-from">from src\/old\.js/);
  assert.match(html, /data-file="0" aria-expanded="true"/);
  assert.match(html, /<div class="pr-file-diff" data-diff="0"><pre class="git-diff"><span class="git-diff-line hunk">@@ -1 \+1,2 @@/);
  assert.match(html, /<div class="pr-file-diff" data-diff="1" hidden><\/div>/);
  assert.match(html, /git-file-code renamed">R</);
  assert.match(ctx.prPatchHtml(FILES.files[1]), /Renamed, nothing else changed/);
  assert.match(ctx.prPatchHtml(FILES.files[2]), /binary file/);
  assert.match(ctx.prPatchHtml(FILES.files[3]), /too large/);
  assert.match(ctx.prFilesHtml({ loading: true }), /Reading the changed files/);
  assert.match(ctx.prFilesHtml({ error: 'HTTP 502' }), /HTTP 502.*data-act="files-retry"/s);
  assert.match(ctx.prFilesHtml({ files: [] }), /No files changed/);
});

test('a closed folder keeps only its own row, and a chain of single folders shares one', () => {
  const ctx = loadContext();
  const files = [{ path: 'apps/web/src/a.js' }, { path: 'apps/web/src/b.js' }, { path: 'README.md' }];
  const drawn = (r) => {
    const indent = '  '.repeat(r.depth);
    if (r.kind !== 'folder') return `${indent}${r.file.path}#${r.file.index}`;
    const closed = r.collapsed ? ' closed' : '';
    return `${indent}${r.name}/ (${r.count})${closed}`;
  };
  const rows = (closed) => plain(ctx.prFileRows(files, 'tree', new Set(closed))).map(drawn);
  assert.deepEqual(rows([]), ['apps/web/src/ (2)', '  apps/web/src/a.js#0', '  apps/web/src/b.js#1', 'README.md#2']);
  assert.deepEqual(rows(['apps/web/src']), ['apps/web/src/ (2) closed', 'README.md#2']);
  assert.deepEqual(
    plain(ctx.prFileRows(files, 'list')).map((r) => r.file.path),
    ['apps/web/src/a.js', 'apps/web/src/b.js', 'README.md'],
  );
});

test("the files' view is remembered for every pull request", () => {
  const ctx = loadContext();
  ctx.localStorage.setItem('pullRequests.fileView', 'list');
  assert.equal(ctx.prFileView(), 'list');
  ctx.localStorage.setItem('pullRequests.fileView', 'something');
  assert.equal(ctx.prFileView(), 'tree');
});

// --- Dialogs ---

test("the Merge dialog offers the repository's merge methods and deleting the branch", () => {
  const ctx = loadContext();
  let html = ctx.prMergeDialogHtml(pr(8), REPO);
  assert.deepEqual(
    [...html.matchAll(/<option value="(\w+)"( selected)?>([^<]+)/g)].map((m) => [m[1], !!m[2], m[3]]),
    [
      ['merge', false, 'Create a merge commit'],
      ['squash', true, 'Squash and merge'],
    ],
  );
  assert.match(html, /id="pr-merge-delete" checked>/);
  assert.match(html, /Your local checkout is not changed/);
  assert.doesNotMatch(html, /gg-dialog-warning/);

  html = ctx.prMergeDialogHtml(pr(8, { crossRepository: true, checks: 'FAILURE', reviewDecision: 'REVIEW_REQUIRED' }), { ...REPO, deleteBranchOnMerge: false });
  assert.match(html, /id="pr-merge-delete" disabled>/);
  assert.match(html, /a fork/);
  assert.match(html, /Its checks failed\./);
  assert.match(html, /not been approved yet/);
});

test('the Merge dialog asks to delete the branch even once its busy state has disabled the checkbox', () => {
  const ctx = loadContext();
  // While gh runs, gitGraphOpenDialog disables every field: the answer is read then.
  const dialog = (method, box) => {
    const fields = { '#pr-merge-method': { value: method }, '#pr-merge-delete': box };
    return { querySelector: (sel) => fields[sel] ?? null };
  };
  assert.deepEqual(plain(ctx.prMergeParams(dialog('squash', { checked: true, disabled: true }), pr(8))), { action: 'merge', method: 'squash', deleteBranch: true, headOid: HEAD });
  assert.equal(ctx.prMergeParams(dialog('merge', { checked: false, disabled: true }), pr(8)).deleteBranch, false);
  // A fork's branch is never deleted, whatever the box says.
  assert.equal(ctx.prMergeParams(dialog('merge', { checked: true, disabled: true }), pr(8, { crossRepository: true })).deleteBranch, false);
  assert.equal('headOid' in ctx.prMergeParams(dialog('rebase', null), pr(8, { headOid: 'abc' })), false);
});

test('every other action has a confirmation of its own', () => {
  const ctx = loadContext();
  assert.match(ctx.prConfirmHtml(pr(8), 'draft'), /A draft cannot be merged/);
  assert.match(ctx.prConfirmHtml(pr(8), 'ready'), /Reviewers are asked/);
  assert.match(ctx.prConfirmHtml(pr(8), 'close'), /closed without merging/);
  assert.match(ctx.prConfirmHtml(pr(8), 'close'), /Change 8.*#8/s);
});
