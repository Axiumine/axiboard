// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  baseChoices,
  checkDuration,
  checkFinishedJob,
  checkGroups,
  checksSummaryText,
  commentType,
  commitDays,
  DETAIL_TABS,
  detailCounts,
  eventText,
  HIDE_REASONS,
  hunkTail,
  isMessage,
  logLines,
  messageActions,
  messageVerb,
  quoteText,
  REVIEW_EVENTS,
  reviewChoices,
  reviewProblem,
  sideChange,
  statusRows,
  timelineBlocks,
  labelHex,
  titleProblem,
  toggleReaction,
} = require('../shared/src/pulls-detail-model.ts');

const { describe, it } = test;

const HEAD = 'c'.repeat(40);

function message(extra = {}) {
  return {
    kind: 'comment',
    id: 'IC_1',
    url: 'https://github.com/acme/widgets/pull/7#issuecomment-1',
    author: 'dev-two',
    avatar: null,
    association: 'MEMBER',
    body: 'Looks good',
    bodyHtml: '<p>Looks good</p>',
    createdAt: '2026-03-02T09:00:00Z',
    editedAt: null,
    mine: true,
    can: { update: true, delete: true, minimize: false, react: true },
    minimized: null,
    reactions: [],
    ...extra,
  };
}

function head(extra = {}) {
  return {
    id: 'PR_7',
    number: 7,
    title: 'Add widgets',
    url: 'https://github.com/acme/widgets/pull/7',
    state: 'OPEN',
    isDraft: false,
    body: '',
    bodyHtml: '',
    author: 'dev-one',
    avatar: null,
    association: 'OWNER',
    createdAt: null,
    editedAt: null,
    mine: true,
    can: { update: true, react: true, close: true, reopen: false, updateBranch: true, label: true, assign: true },
    mergeStateStatus: 'CLEAN',
    mergeable: 'MERGEABLE',
    reviewDecision: null,
    head: 'feature',
    headOid: HEAD,
    base: 'main',
    crossRepository: false,
    checks: null,
    comments: 4,
    commitCount: 2,
    reactions: [],
    reviewers: [],
    assignees: [],
    labels: [],
    pendingReviewId: null,
    ...extra,
  };
}

function thread(id, reviewId) {
  return { id, path: 'src/a.ts', line: 3, resolved: false, outdated: false, resolvedBy: null, can: { resolve: true, unresolve: false, reply: true }, reviewId, diffHunk: '', comments: [] };
}

describe('an open pull request', () => {
  it('counts its tabs from the conversation once read, the checks once read, the files from the list', () => {
    assert.deepEqual(detailCounts({ changedFiles: 3 }, undefined, undefined, undefined), { conversation: null, commits: null, checks: null, files: 3 });
    assert.deepEqual(detailCounts({ changedFiles: 3 }, head(), undefined, { ok: true, checks: [] }), { conversation: 4, commits: 2, checks: 0, files: 3 });
    assert.equal(detailCounts({ changedFiles: 3 }, head(), { ok: true, totalCount: 9, commits: [] }, undefined).commits, 9);
  });

  it("lays the timeline out as GitHub: commits grouped, each review with its threads, unread reviews' threads last", () => {
    const commit = (n) => ({ kind: 'commit', oid: String(n).repeat(40), short: String(n).repeat(7), headline: `Step ${n}`, author: 'dev-one', createdAt: null, checks: null, url: '' });
    const items = [commit(1), commit(2), message({ kind: 'review', id: 'PRR_1', state: 'COMMENTED', body: '' }), { kind: 'event', type: 'closed', actor: 'dev-one', createdAt: null }, message({ kind: 'review', id: 'PRR_2', state: 'APPROVED', body: 'Nice' })];
    const threads = [thread('T1', 'PRR_1'), thread('T2', 'PRR_9')];
    assert.deepEqual(
      timelineBlocks(items, threads, true).map((b) => b.kind),
      ['commits', 'review-line', 'thread', 'event', 'message'],
    );
    assert.deepEqual(
      timelineBlocks(items, threads, false)
        .map((b) => b.key)
        .slice(-1),
      ['t:T2'],
    );
  });

  it('words events and messages as the desktop does', () => {
    assert.equal(eventText({ kind: 'event', type: 'base-changed', actor: 'dev-one', createdAt: null, from: 'develop', to: 'main' }), 'dev-one changed the base branch from develop to main');
    assert.equal(eventText({ kind: 'event', type: 'assigned', actor: 'dev-one', createdAt: null, subject: 'dev-one' }), 'dev-one self-assigned this');
    assert.equal(eventText({ kind: 'event', type: 'labeled', actor: 'bot', createdAt: null, label: { name: 'bug', color: 'd73a4a' } }), 'bot added the bug label');
    assert.equal(messageVerb({ kind: 'review', state: 'CHANGES_REQUESTED' }), 'requested changes');
    assert.equal(messageVerb({ kind: 'description' }), 'opened this');
  });

  it('offers on a message what GitHub lets this account do with it', () => {
    assert.deepEqual(messageActions(message()), ['copy', 'quote', 'edit', 'web', 'delete']);
    assert.deepEqual(messageActions(message({ can: { update: false, delete: false, minimize: true, react: true } })), ['copy', 'quote', 'hide', 'web']);
    assert.deepEqual(messageActions(message({ minimized: 'spam', can: { update: false, delete: false, minimize: true, react: true } })), ['copy', 'quote', 'unhide', 'web']);
    assert.deepEqual(messageActions(message({ kind: 'review', id: 'PRR_1' })), ['copy', 'quote', 'edit', 'web']);
    assert.equal(commentType(message({ kind: 'review-comment' })), 'review-comment');
    assert.equal(commentType(message()), 'issue');
    assert.equal(quoteText('a\n\nb'), '> a\n>\n> b\n\n');
  });

  it('turns a reaction on and off before GitHub answers', () => {
    assert.deepEqual(toggleReaction([], 'HEART'), [{ content: 'HEART', count: 1, mine: true }]);
    assert.deepEqual(toggleReaction([{ content: 'HEART', count: 2, mine: false }], 'HEART'), [{ content: 'HEART', count: 3, mine: true }]);
    assert.deepEqual(toggleReaction([{ content: 'HEART', count: 1, mine: true }], 'HEART'), []);
  });

  it('checks a title and a review before they go', () => {
    assert.match(titleProblem('  '), /empty/);
    assert.match(titleProblem('a\nb'), /one line/);
    assert.match(titleProblem('x'.repeat(257)), /256/);
    assert.equal(titleProblem('Fine'), null);
    assert.deepEqual(
      reviewChoices(true).map((c) => [c.key, c.disabled]),
      [
        ['COMMENT', false],
        ['APPROVE', true],
        ['REQUEST_CHANGES', true],
      ],
    );
    assert.equal(reviewProblem('APPROVE', '', false), null);
    assert.match(reviewProblem('COMMENT', ' ', false), /Write/);
    assert.match(reviewProblem('APPROVE', 'ok', true), /own pull request/);
  });

  it('says what the box at the end shows, Update branch only when behind and allowed', () => {
    const behind = statusRows(head({ checks: 'SUCCESS', reviewDecision: 'REVIEW_REQUIRED', mergeStateStatus: 'BEHIND' }));
    assert.deepEqual(
      behind.rows.map((r) => r.text),
      ['All checks have passed', 'Review required', 'This branch is out-of-date with the base branch'],
    );
    assert.equal(behind.canUpdateBranch, true);
    assert.equal(statusRows(head({ mergeStateStatus: 'BEHIND', can: { ...head().can, updateBranch: false } })).canUpdateBranch, false);
    assert.deepEqual(statusRows(head({ state: 'MERGED' })).rows, []);
  });

  it('keeps the end of a hunk, groups commits by day', () => {
    assert.equal(hunkTail('@@ -1,9 +1,9 @@\n1\n2\n3\n4\n5\n6\n7', 3), '@@ -1,9 +1,9 @@\n5\n6\n7');
    const days = commitDays([
      { oid: 'a', short: 'a', headline: '', body: '', date: '2026-03-02T10:00:00Z', author: '', avatar: null, url: '', checks: null },
      { oid: 'b', short: 'b', headline: '', body: '', date: '2026-03-02T11:00:00Z', author: '', avatar: null, url: '', checks: null },
      { oid: 'c', short: 'c', headline: '', body: '', date: '2026-03-04T10:00:00Z', author: '', avatar: null, url: '', checks: null },
    ]);
    assert.deepEqual(
      days.map((d) => [d.day, d.commits.length]),
      [
        ['2 Mar 2026', 2],
        ['4 Mar 2026', 1],
      ],
    );
  });

  it('sorts checks by workflow, with the failed runs to start again and the finished jobs with a log', () => {
    const check = (extra) => ({
      kind: 'run',
      id: 1,
      name: 'test',
      title: '',
      group: 'CI',
      app: '',
      runId: 5,
      event: '',
      status: 'COMPLETED',
      conclusion: 'FAILURE',
      bucket: 'fail',
      startedAt: '2026-03-02T10:00:00Z',
      completedAt: '2026-03-02T10:01:05Z',
      url: '',
      required: false,
      actions: true,
      ...extra,
    });
    const groups = checkGroups([check({}), check({ id: 2, bucket: 'pass' }), check({ kind: 'status', id: null, group: '', runId: null, actions: false, bucket: 'pass' })]);
    assert.deepEqual(
      groups.map((g) => [g.name, g.checks.length, g.failedRuns]),
      [
        ['CI', 2, [5]],
        ['Other checks', 1, []],
      ],
    );
    assert.equal(checkFinishedJob(check({})), true);
    assert.equal(checkFinishedJob(check({ status: 'IN_PROGRESS' })), false);
    assert.equal(checkDuration('2026-03-02T10:00:00Z', '2026-03-02T10:01:05Z'), '1m 5s');
    assert.equal(checksSummaryText({ fail: 1, pass: 2, pending: 0, skipped: 3, cancelled: 0 }), '1 failing, 3 skipped, 2 successful');
  });

  it("shows the end of a log with GitHub Actions' marks read", () => {
    const shown = logLines('##[group]Run\nok\n##[endgroup]\n##[error]boom', 2);
    assert.equal(shown.cut, true);
    assert.deepEqual(shown.lines, [
      { text: 'ok', tone: 'plain' },
      { text: 'boom', tone: 'error' },
    ]);
    assert.deepEqual(logLines('##[group]Run').lines, [{ text: '▸ Run', tone: 'group' }]);
  });

  it('offers branches for Change base and works out what a sidebar picker saves', () => {
    assert.deepEqual(baseChoices({ ok: true, branches: ['develop', 'feature', 'main', 'release'], defaultBranch: 'release' }, { head: 'feature', base: 'main' }), ['release', 'develop']);
    const h = head({
      reviewers: [
        { kind: 'user', login: 'dev-two', name: 'dev-two', state: 'APPROVED' },
        { kind: 'team', login: 'core', name: 'Core', state: 'REQUESTED' },
      ],
      labels: [{ id: 'L_1', name: 'bug', color: 'd73a4a', description: '' }],
    });
    assert.equal(sideChange('reviewers', h, new Set(['dev-two'])), null);
    assert.deepEqual(sideChange('reviewers', h, new Set(['dev-two', 'dev-three'])), { kind: 'reviewers', pullRequestId: 'PR_7', users: ['dev-two', 'dev-three'], teams: ['core'] });
    assert.deepEqual(sideChange('labels', h, new Set(['L_2'])), { kind: 'labels', pullRequestId: 'PR_7', add: ['L_2'], remove: ['L_1'] });
    assert.equal(sideChange('labels', h, new Set(['L_1'])), null);
    assert.equal(labelHex('d73a4a'), '#d73a4a');
    assert.equal(labelHex('nope'), null);
    assert.equal(labelHex(''), null);
  });
});

describe("an open pull request's names and counts", () => {
  it('names its tabs, the reasons to hide a comment and the three reviews', () => {
    assert.deepEqual(
      DETAIL_TABS.map((t) => `${t.key} ${t.label} ${t.short}`),
      ['conversation Conversation Conversation', 'commits Commits Commits', 'checks Checks Checks', 'files Files changed Files'],
    );
    assert.deepEqual(
      HIDE_REASONS.map((r) => `${r.key} ${r.label}`),
      ['OUTDATED Outdated', 'RESOLVED Resolved', 'DUPLICATE Duplicate', 'OFF_TOPIC Off-topic', 'SPAM Spam', 'ABUSE Abuse'],
    );
    assert.deepEqual(
      REVIEW_EVENTS.map((e) => `${e.key} ${e.label}`),
      ['COMMENT Comment', 'APPROVE Approve', 'REQUEST_CHANGES Request changes'],
    );
    assert.deepEqual(
      reviewChoices(false).map((c) => c.disabled),
      [false, false, false],
    );
  });

  it('counts the commits read, else those of the conversation or the list', () => {
    const commits = (answer, pr = {}, of) => detailCounts({ changedFiles: 1, ...pr }, of, answer, undefined).commits;
    assert.equal(commits({ ok: true, commits: [{}, {}, {}] }, {}, head()), 3);
    assert.equal(commits({ ok: true }, { commitCount: 5 }, head()), null);
    assert.equal(commits({ ok: false }, { commitCount: 5 }, head()), 2);
    assert.equal(commits(undefined, { commitCount: 5 }), 5);
  });

  it('counts the comments of the list until the conversation is read, and the checks only when they are', () => {
    const counts = (checks) => detailCounts({ changedFiles: 1, comments: 6 }, undefined, undefined, checks);
    assert.equal(counts(undefined).conversation, 6);
    assert.equal(counts({ ok: true, checks: [{}, {}] }).checks, 2);
    assert.equal(counts({ ok: true }).checks, 0);
    assert.equal(counts({ ok: false }).checks, null);
  });
});

describe('the timeline', () => {
  const keys = (items, threads = [], hasNextPage = true) => timelineBlocks(items, threads, hasNextPage).map((b) => `${b.kind} ${b.key}`);

  it('tells a message from a commit and an event', () => {
    for (const kind of ['description', 'comment', 'review', 'review-comment']) assert.equal(isMessage(message({ kind })), true, kind);
    assert.equal(isMessage({ kind: 'commit' }), false);
    assert.equal(isMessage({ kind: 'event' }), false);
  });

  it('puts no thread under a comment, only under its review or at the end', () => {
    const threads = [thread('T1', 'IC_1')];
    assert.deepEqual(keys([message()], threads), ['message m:IC_1']);
    assert.deepEqual(keys([message()], threads, false), ['message m:IC_1', 'thread t:T1']);
  });

  it('makes a review one line only when it is nothing but its threads', () => {
    const review = (extra) => message({ kind: 'review', id: 'PRR_1', state: 'COMMENTED', body: ' ', ...extra });
    const threads = [thread('T1', 'PRR_1'), thread('T2', 'PRR_1')];
    assert.deepEqual(keys([review()], threads), ['review-line m:PRR_1', 'thread t:T1', 'thread t:T2']);
    assert.deepEqual(keys([review()]), ['message m:PRR_1']);
    assert.deepEqual(keys([review({ body: 'See below' })], threads.slice(0, 1)), ['message m:PRR_1', 'thread t:T1']);
    assert.deepEqual(keys([review({ state: 'APPROVED' })], threads.slice(0, 1)), ['message m:PRR_1', 'thread t:T1']);
  });

  it('keeps the commits that end it', () => {
    assert.deepEqual(keys([message(), { kind: 'commit', oid: 'abc' }]), ['message m:IC_1', 'commits c:abc']);
  });
});

describe('the words of the conversation', () => {
  const said = (type, extra = {}) => eventText({ kind: 'event', type, actor: 'dev-one', createdAt: null, ...extra });

  it('says what happened to the branch and the pull request', () => {
    assert.equal(said('force-pushed', { from: 'aaa1111', to: 'bbb2222' }), 'dev-one force-pushed the branch from aaa1111 to bbb2222');
    assert.equal(said('renamed', { from: 'Old', to: 'New' }), 'dev-one changed the title from “Old” to “New”');
    assert.equal(said('closed'), 'dev-one closed this');
    assert.equal(said('reopened'), 'dev-one reopened this');
    assert.equal(said('merged', { commit: 'abc1234', to: 'main' }), 'dev-one merged commit abc1234 into main');
    assert.equal(said('ready'), 'dev-one marked this pull request as ready for review');
    assert.equal(said('draft'), 'dev-one marked this pull request as draft');
    assert.equal(said('branch-deleted', { to: 'feature' }), 'dev-one deleted the feature branch');
    assert.equal(said('branch-restored'), 'dev-one restored the head branch');
  });

  it('says whom it was about, or someone', () => {
    const subject = 'dev-two';
    assert.equal(said('review-requested', { subject }), 'dev-one requested a review from dev-two');
    assert.equal(said('review-requested'), 'dev-one requested a review from someone');
    assert.equal(said('review-request-removed', { subject }), 'dev-one removed the review request for dev-two');
    assert.equal(said('review-request-removed'), 'dev-one removed the review request for someone');
    assert.equal(said('review-dismissed', { subject, message: 'out of date' }), "dev-one dismissed dev-two's review: out of date");
    assert.equal(said('review-dismissed'), "dev-one dismissed someone's review");
    assert.equal(said('assigned', { subject }), 'dev-one assigned dev-two');
    assert.equal(said('assigned'), 'dev-one assigned someone');
    assert.equal(said('unassigned', { subject }), 'dev-one unassigned dev-two');
    assert.equal(said('unassigned'), 'dev-one unassigned someone');
  });

  it('names the label, and the actor or ghost, with nothing more for an event it does not know', () => {
    const label = { name: 'bug', color: 'd73a4a' };
    assert.equal(said('labeled'), 'dev-one added the  label');
    assert.equal(said('unlabeled', { label }), 'dev-one removed the bug label');
    assert.equal(said('unlabeled'), 'dev-one removed the  label');
    assert.equal(said('closed', { actor: '' }), 'ghost closed this');
    assert.equal(said('pinned'), 'dev-one');
  });

  it('says what a comment or a review did', () => {
    const verb = (state) => messageVerb({ kind: 'review', state });
    assert.deepEqual(['APPROVED', 'COMMENTED', 'DISMISSED', 'PENDING'].map(verb), ['approved these changes', 'reviewed', 'reviewed (dismissed)', 'started a review']);
    assert.equal(verb(undefined), 'reviewed');
    assert.equal(verb('SOMETHING_NEW'), 'reviewed');
    assert.equal(messageVerb({ kind: 'comment' }), 'commented');
    assert.equal(messageVerb({ kind: 'review-comment' }), 'commented');
    assert.equal(commentType({ kind: 'review' }), 'review');
  });
});

describe('what is done on a message', () => {
  const can = { update: false, delete: true, minimize: true, react: true };

  it('offers no link without an address, no Hide on what cannot be minimized, Delete on comments only', () => {
    assert.deepEqual(messageActions(message({ url: '' })), ['quote', 'edit', 'delete']);
    assert.deepEqual(messageActions(message({ kind: 'review-comment', can })), ['copy', 'quote', 'hide', 'web', 'delete']);
    assert.deepEqual(messageActions(message({ kind: 'description', can })), ['copy', 'quote', 'web']);
    assert.deepEqual(messageActions(message({ kind: 'review', can })), ['copy', 'quote', 'web']);
    assert.deepEqual(messageActions(message({ id: '', can })), ['copy', 'quote', 'web', 'delete']);
  });

  it('quotes an empty body and one with Windows line ends', () => {
    assert.equal(quoteText('a\r\nb\r\n\r\n'), '> a\n> b\n\n');
    assert.equal(quoteText(''), '>\n\n');
    assert.equal(quoteText(undefined), '>\n\n');
  });

  it('changes only the reaction pressed, and keeps it while others have it', () => {
    const up = { content: 'THUMBS_UP', count: 1, mine: false };
    const heart = (count, mine) => ({ content: 'HEART', count, mine });
    assert.deepEqual(toggleReaction([up], 'HEART'), [up, heart(1, true)]);
    assert.deepEqual(toggleReaction([up, heart(2, false)], 'HEART'), [up, heart(3, true)]);
    assert.deepEqual(toggleReaction([up, heart(3, true)], 'HEART'), [up, heart(2, false)]);
  });
});

describe('the status, the commits and the checks', () => {
  const rows = (extra) => statusRows(head(extra)).rows.map((r) => `${r.tone}: ${r.text}`);

  it('says how the checks and the review stand', () => {
    for (const checks of ['FAILURE', 'ERROR']) assert.deepEqual(rows({ checks }), ['bad: Some checks were not successful'], checks);
    for (const checks of ['PENDING', 'EXPECTED']) assert.deepEqual(rows({ checks }), ['warn: Some checks haven’t completed yet'], checks);
    assert.deepEqual(rows({ reviewDecision: 'APPROVED' }), ['good: Changes approved']);
    assert.deepEqual(rows({ reviewDecision: 'CHANGES_REQUESTED' }), ['bad: Changes requested']);
  });

  it('says a conflict and a draft, and nothing when there is nothing to say', () => {
    assert.deepEqual(rows({ mergeable: 'CONFLICTING', isDraft: true }), ['bad: This branch has conflicts with main that must be resolved', 'muted: This pull request is still a work in progress']);
    assert.deepEqual(statusRows(head()), { rows: [], canUpdateBranch: false });
  });

  it('cuts a hunk with no header to its last lines, five unless told', () => {
    assert.equal(hunkTail('1\n2\n3', 2), '2\n3');
    assert.equal(hunkTail('1\n2\n3\n4\n5\n6'), '2\n3\n4\n5\n6');
    assert.equal(hunkTail(''), '');
    assert.equal(hunkTail(undefined), '');
  });

  it('puts the commits with no readable date together', () => {
    const days = commitDays([{ date: null }, { date: 'soon' }, { date: '2026-03-02T10:00:00Z' }]);
    assert.deepEqual(
      days.map((d) => [d.day, d.commits.length]),
      [
        ['Unknown date', 2],
        ['2 Mar 2026', 1],
      ],
    );
  });

  it('sums up every kind of check, or nothing', () => {
    assert.equal(checksSummaryText({ fail: 1, pending: 2, cancelled: 3, skipped: 4, pass: 5 }), '1 failing, 2 in progress, 3 cancelled, 4 skipped, 5 successful');
    assert.equal(checksSummaryText(undefined), '');
  });

  it('lists a failed run once, and only one of GitHub Actions that has an id', () => {
    const check = (extra) => ({ group: 'CI', actions: true, runId: 5, bucket: 'fail', ...extra });
    const failed = (checks) => checkGroups(checks)[0].failedRuns;
    assert.deepEqual(failed([check(), check(), check({ runId: 6 })]), [5, 6]);
    assert.deepEqual(failed([check({ actions: false }), check({ runId: null })]), []);
    assert.equal(checkFinishedJob({ actions: false, id: 1, status: 'COMPLETED' }), false);
    assert.equal(checkFinishedJob({ actions: true, id: null, status: 'COMPLETED' }), false);
  });

  it('says how long a check took, or nothing when the times do not tell', () => {
    const start = '2026-03-02T10:00:00Z';
    assert.equal(checkDuration(start, start), '0s');
    assert.equal(checkDuration(start, '2026-03-02T10:00:45Z'), '45s');
    assert.equal(checkDuration(start, '2026-03-02T11:02:30Z'), '1h 2m');
    assert.equal(checkDuration(null, start), '');
    assert.equal(checkDuration(start, null), '');
    assert.equal(checkDuration(start, '2026-03-02T09:59:59Z'), '');
  });
});

describe('a log, a base and the sidebar', () => {
  it('reads every mark, and an empty log as one empty line', () => {
    assert.deepEqual(logLines('##[warning]a\n##[notice]b\n##[command]c\n##[debug]d').lines, [
      { text: 'a', tone: 'warning' },
      { text: 'b', tone: 'plain' },
      { text: 'c', tone: 'plain' },
      { text: 'd', tone: 'plain' },
    ]);
    const empty = { cut: false, lines: [{ text: '', tone: 'plain' }] };
    assert.deepEqual(logLines(''), empty);
    assert.deepEqual(logLines(undefined), empty);
  });

  it('keeps the last 400 lines of a log unless told', () => {
    const shown = logLines(Array.from({ length: 401 }, (_, i) => String(i)).join('\n'));
    assert.deepEqual([shown.cut, shown.lines.length, shown.lines[0].text], [true, 400, '1']);
  });

  it('keeps the order of the branches when the default is not a choice, and has none unread', () => {
    const pr = { head: 'feature', base: 'main' };
    const branches = ['develop', 'feature', 'main', 'release'];
    assert.deepEqual(baseChoices({ ok: true, branches, defaultBranch: 'main' }, pr), ['develop', 'release']);
    assert.deepEqual(baseChoices({ ok: true, branches, defaultBranch: null }, pr), ['develop', 'release']);
    assert.deepEqual(baseChoices(undefined, pr), []);
    assert.deepEqual(baseChoices({ ok: false }, pr), []);
  });

  it('saves other reviewers of the same number, asking again only the teams still asked', () => {
    const h = head({
      reviewers: [
        { kind: 'user', login: 'dev-two', name: 'dev-two', state: 'APPROVED' },
        { kind: 'team', login: 'core', name: 'Core', state: 'APPROVED' },
      ],
    });
    assert.deepEqual(sideChange('reviewers', h, new Set(['dev-three'])), { kind: 'reviewers', pullRequestId: 'PR_7', users: ['dev-three'], teams: [] });
  });

  it('adds and removes assignees apart from the labels', () => {
    const h = head({ assignees: [{ id: 'U_1' }], labels: [{ id: 'L_1' }] });
    const change = (ids) => sideChange('assignees', h, new Set(ids));
    assert.deepEqual(change(['U_1', 'U_2']), { kind: 'assignees', pullRequestId: 'PR_7', add: ['U_2'], remove: [] });
    assert.deepEqual(change([]), { kind: 'assignees', pullRequestId: 'PR_7', add: [], remove: ['U_1'] });
    assert.equal(change(['U_1']), null);
  });
});
