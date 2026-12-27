// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of pull-request-detail-view.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadContext, PR, fakePurify, freshD, message, NOW, plain } = require('./helpers/pull-request-detail-view-world');

test('the box at the end: checks, reviews, conflicts, and Update branch when it is behind and GitHub allows it', () => {
  const ctx = loadContext();
  const head = { checks: 'SUCCESS', reviewDecision: 'APPROVED', mergeable: 'MERGEABLE', mergeStateStatus: 'BEHIND', can: { updateBranch: true } };
  const html = ctx.prdStatusBoxHtml(PR, { pr: head });
  assert.match(html, /pr-status-row--ok.*All checks have passed/s);
  assert.match(html, /Changes approved/);
  assert.match(html, /out-of-date with the base branch/);
  assert.match(html, /data-act="update-branch" data-method="MERGE">Update with merge commit/);
  assert.match(html, /data-act="update-branch" data-method="REBASE">Update with rebase/);
  assert.doesNotMatch(ctx.prdStatusBoxHtml(PR, { pr: { ...head, can: { updateBranch: false } } }), /data-act="update-branch"/);
  assert.match(ctx.prdStatusBoxHtml(PR, { pr: { ...head, mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' } }), /conflicts with main that must be resolved/);
  assert.equal(ctx.prdStatusBoxHtml({ ...PR, state: 'MERGED' }, { pr: head }), '');
});

test('the composer: Comment, with Close with comment on an open one and Reopen with comment on a closed one, when allowed', () => {
  const ctx = loadContext();
  const drafts = new Map([['composer:7', 'half written']]);
  const acts = (html) => [...html.matchAll(/data-editor-act="([a-z]+)"/g)].map((m) => m[1]);
  const open = ctx.prdComposerHtml(PR, { pr: { can: { close: true, reopen: false } } }, drafts);
  assert.deepEqual(acts(open), ['close', 'comment']);
  assert.match(open, />half written<\/textarea>/);
  assert.deepEqual(acts(ctx.prdComposerHtml(PR, { pr: { can: { close: false } } }, drafts)), ['comment']);
  assert.deepEqual(acts(ctx.prdComposerHtml({ ...PR, state: 'CLOSED' }, { pr: { can: { close: false, reopen: true } } }, drafts)), ['reopen', 'comment']);
});

test('the sidebar: reviewers with their state, assignees, labels, a gear where GitHub lets this account change them', () => {
  const ctx = loadContext();
  const head = {
    state: 'OPEN',
    can: { update: true, assign: false, label: true },
    reviewers: [
      { kind: 'user', login: 'dev-two', avatar: null, state: 'APPROVED' },
      { kind: 'team', login: 'core', name: 'Core', state: 'REQUESTED' },
    ],
    assignees: [],
    labels: [{ id: 'L_1', name: 'bug', color: 'd73a4a', description: 'Something is wrong' }],
  };
  const html = ctx.prdSidebarHtml(head);
  assert.deepEqual(
    [...html.matchAll(/data-act="side-edit" data-side="([a-z]+)"/g)].map((m) => m[1]),
    ['reviewers', 'labels'],
  );
  assert.match(html, /dev-two<\/span><span class="pr-dot pr-dot--ok" title="Approved"/);
  assert.match(html, /Core<\/span><span class="pr-dot pr-dot--wait" title="Awaiting review"/);
  assert.match(html, /No one assigned/);
  assert.match(html, /title="Something is wrong">bug<\/span>/);
  // Reviewers are asked for on an open pull request only.
  assert.doesNotMatch(ctx.prdSidebarHtml({ ...head, state: 'MERGED' }), /data-side="reviewers" title/);
});

test('a whole conversation: the description first, the timeline, Load more, the box and the composer, the sidebar beside', () => {
  const purify = fakePurify();
  const ctx = loadContext({ window: { api: {}, DOMPurify: purify } });
  const d = freshD(ctx);
  assert.match(ctx.prdConversationHtml(null, { pr: PR, d, drafts: new Map() }), /Reading the conversation/);
  assert.match(ctx.prdConversationHtml({ error: 'HTTP 502' }, { pr: PR, d, drafts: new Map() }), /HTTP 502.*data-act="tab-retry"/s);
  const conv = {
    pr: { id: 'PR_7', state: 'OPEN', author: 'dev-one', body: 'Why', bodyHtml: '<p>Why</p>', can: { update: true, close: true }, reviewers: [], assignees: [], labels: [], reactions: [] },
    items: [message()],
    threads: [],
    hasNextPage: true,
  };
  const html = ctx.prdConversationHtml(conv, { pr: PR, now: NOW, d, drafts: new Map() });
  const order = [...html.matchAll(/<article class="pr-msg[^"]*" data-msg="(PR_7|IC_1)"|data-act="timeline-more"|class="pr-composer"|class="pr-sidebar"/g)].map((m) => m[1] || m[0]);
  assert.deepEqual(order, ['PR_7', 'IC_1', 'data-act="timeline-more"', 'class="pr-composer"', 'class="pr-sidebar"']);
  assert.ok(purify.calls.every((c) => typeof c.options === 'object'));
});

test('the "…" of a message offers what GitHub lets this account do with it', () => {
  const ctx = loadContext();
  const d = freshD(ctx, { conversation: { pr: { url: 'https://github.com/acme/widgets/pull/7' }, threads: [] } });
  const menu = (m) => plain(ctx.prdMessageMenuItems({ d, data: { drafts: new Map() }, pr: PR }, m).map((i) => (i.sep ? '—' : i.label)));
  assert.deepEqual(menu(message()), ['Copy link', 'Quote reply', 'Edit', 'Open on GitHub', '—', 'Delete…']);
  assert.deepEqual(menu(message({ mine: false, can: { update: false, delete: false, minimize: true, react: true } })), ['Copy link', 'Quote reply', 'Hide', 'Open on GitHub']);
  assert.deepEqual(menu(message({ minimized: 'spam', can: { update: false, delete: false, minimize: true, react: true } })), ['Copy link', 'Quote reply', 'Unhide', 'Open on GitHub']);
  assert.deepEqual(menu(message({ kind: 'description', id: 'PR_7', url: '' })), ['Copy link', 'Quote reply', 'Edit description', 'Open on GitHub']);
  // A review can be edited, never deleted from here.
  assert.deepEqual(menu(message({ kind: 'review', id: 'PRR_1' })), ['Copy link', 'Quote reply', 'Edit', 'Open on GitHub']);
});

// --- Commits ---

test('commits by day, each with its check, its short hash to copy and its page; an open one shows its message and files', () => {
  const ctx = loadContext();
  const d = freshD(ctx);
  const entry = {
    list: [
      { oid: 'a'.repeat(40), short: 'aaaaaaa', headline: 'First', body: '', date: '2026-01-03T10:00:00Z', author: 'dev-one', avatar: null, url: 'https://github.com/acme/widgets/commit/a', checks: 'SUCCESS' },
      { oid: 'b'.repeat(40), short: 'bbbbbbb', headline: 'Second <x>', body: 'Because\nreasons', date: '2026-01-05T10:00:00Z', author: 'dev-two', avatar: null, url: '', checks: null },
    ],
    totalCount: 2,
    truncated: false,
  };
  let html = ctx.prdCommitsHtml(entry, { d, now: NOW });
  assert.deepEqual(
    [...html.matchAll(/Commits on ([^<]+)</g)].map((m) => m[1]),
    ['3 Jan 2026', '5 Jan 2026'],
  );
  assert.match(html, /First<span class="pr-dot pr-dot--ok"/);
  assert.match(html, /Second &lt;x&gt;/);
  assert.match(html, /data-act="copy-sha" title="Copy the full hash: a{40}">aaaaaaa</);
  assert.equal((html.match(/data-act="commit-web"/g) || []).length, 1);
  assert.doesNotMatch(html, /pr-commit-detail/);
  d.openCommits.add('b'.repeat(40));
  html = ctx.prdCommitsHtml(entry, { d, now: NOW });
  assert.match(html, /<pre class="pr-commit-body">Because\nreasons<\/pre><div class="pr-commit-files" data-commit-files="b{40}">/);
  assert.match(ctx.prdCommitsHtml({ ...entry, truncated: true }, { d }), /first 250 commits/);
  assert.match(ctx.prdCommitsHtml(null, { d }), /Reading the commits/);
});

// --- Checks ---

function check(extra = {}) {
  return {
    kind: 'run',
    id: 11,
    name: 'test',
    title: '',
    group: 'CI',
    runId: 1,
    event: 'pull_request',
    status: 'COMPLETED',
    conclusion: 'FAILURE',
    bucket: 'fail',
    startedAt: '2026-01-04T10:00:00Z',
    completedAt: '2026-01-04T10:03:12Z',
    url: 'https://github.com/acme/widgets/actions/runs/1/job/11',
    required: true,
    actions: true,
    ...extra,
  };
}

test('checks by workflow, with a summary, Log and Re-run for finished Actions jobs, Re-run failed jobs per run, Details', () => {
  const ctx = loadContext();
  const d = freshD(ctx);
  const entry = {
    list: [
      check(),
      check({ id: 12, name: 'lint', bucket: 'pass', conclusion: 'SUCCESS', required: false }),
      check({ id: 13, name: 'build', status: 'IN_PROGRESS', conclusion: null, bucket: 'pending', completedAt: null }),
      check({ kind: 'status', id: null, name: 'deploy/preview', group: '', runId: null, actions: false, bucket: 'pass', title: 'Deployed', url: 'https://preview.example/7' }),
    ],
    summary: { pass: 2, fail: 1, pending: 1, skipped: 0, cancelled: 0 },
  };
  const html = ctx.prdChecksHtml(entry, { d });
  assert.match(html, /<div class="pr-checks-head">1 failing, 1 in progress, 2 successful<\/div>/);
  assert.deepEqual(
    [...html.matchAll(/class="pr-check-group-head"><span>([^<]+)</g)].map((m) => m[1]),
    ['CI', 'Other checks'],
  );
  assert.equal((html.match(/data-act="rerun-failed" data-run="1"/g) || []).length, 1);
  assert.match(html, /<span class="pr-check-name">test<\/span>\s*<span class="pr-flag">Required<\/span>/);
  assert.match(html, /<span class="pr-check-time">3m 12s<\/span>/);
  // A running job has no log or re-run yet; a status from another app has only Details.
  assert.deepEqual(
    [...html.matchAll(/data-act="(check-log|rerun-job)" data-job="(\d+)"/g)].map((m) => `${m[1]}:${m[2]}`),
    ['check-log:11', 'rerun-job:11', 'check-log:12', 'rerun-job:12'],
  );
  assert.match(html, /data-act="check-details" data-url="https:\/\/preview\.example\/7"/);

  d.openLogs.add(11);
  assert.match(ctx.prdChecksHtml(entry, { d }), /Hide log.*Reading the log/s);
  d.logs.set(11, { text: '<error> at line 3', truncated: true });
  const withLog = ctx.prdChecksHtml(entry, { d });
  assert.match(withLog, /Only the end of the log is shown/);
  assert.match(withLog, /<pre class="pr-log" data-log="11">&lt;error&gt; at line 3<\/pre>/);
  assert.match(ctx.prdChecksHtml({ list: [], summary: {} }, { d }), /No checks on the last commit/);
});

test("a job's log reads GitHub Actions' marks: groups, errors, warnings; everything escaped", () => {
  const ctx = loadContext();
  assert.equal(ctx.prdLogHtml('##[group]Run tests\nok <1>\n##[endgroup]\n##[error]Process failed <2>\n##[warning]slow\n##[debug]noise'), '<span class="pr-log-group">▸ Run tests</span>\nok &lt;1&gt;\n<span class="pr-log-error">Process failed &lt;2&gt;</span>\n<span class="pr-log-warning">slow</span>\nnoise');
});

test('small helpers: durations, label colours on the dark page, the branches Change base offers', () => {
  const ctx = loadContext();
  assert.equal(ctx.prdDuration('2026-01-01T00:00:00Z', '2026-01-01T00:00:45Z'), '45s');
  assert.equal(ctx.prdDuration('2026-01-01T00:00:00Z', '2026-01-01T01:02:00Z'), '1h 2m');
  assert.equal(ctx.prdDuration(null, '2026-01-01T00:00:00Z'), '');
  // A dark label is lightened for its text; a light one hardly.
  assert.match(ctx.prdLabelStyle('0e8a16'), /--label-text:rgb\(135,197,139\)/);
  assert.match(ctx.prdLabelStyle('fbca04'), /--label-text:rgb\(251,207,29\)/);
  assert.match(ctx.prdLabelStyle('not-a-colour'), /--label-bg:rgba\(138,138,160,0\.18\)/);
  assert.deepEqual(plain(ctx.prBaseChoices({ branches: ['develop', 'feature', 'main', 'release'], defaultBranch: 'release' }, { head: 'feature', base: 'main' })), ['release', 'develop']);
});

test("Review changes: Comment, Approve, Request changes; the last two off on one's own pull request", () => {
  const ctx = loadContext();
  // The radios as the component renders them: the attributes in React's order, so each is read by name.
  const radios = (html) => [...html.matchAll(/<input type="radio"[^>]*>/g)].map((m) => `${/ value="([A-Z_]+)"/.exec(m[0])[1]}${/ checked(?=[ />=])/.test(m[0]) ? ' checked' : ''}${/ disabled(?=[ />=])/.test(m[0]) ? ' disabled' : ''}`);
  const theirs = ctx.prdReviewDialogHtml(PR, { mine: false });
  assert.deepEqual(radios(theirs), ['COMMENT checked', 'APPROVE', 'REQUEST_CHANGES']);
  const mine = ctx.prdReviewDialogHtml(PR, { mine: true });
  assert.deepEqual(radios(mine), ['COMMENT checked', 'APPROVE disabled', 'REQUEST_CHANGES disabled']);
  assert.match(mine, /does not let you approve or request changes on your own pull request/);
});
