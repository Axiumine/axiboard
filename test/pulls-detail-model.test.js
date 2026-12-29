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
  detailCounts,
  eventText,
  hunkTail,
  logLines,
  messageActions,
  messageVerb,
  quoteText,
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
