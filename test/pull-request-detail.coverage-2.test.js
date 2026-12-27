// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/pull-request-detail.ts, more of what test/pull-request-detail.test.js and its coverage test leave out: reviewers, reviews
// and events with fields missing, commits and checks over several pages or with parts of the answer missing, the retry of a log, and
// the lists of branches, labels and users when GitHub leaves out what is empty.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const pr = require(srcPaths.file('pull-requests'));
const detail = require(srcPaths.file('pull-request-detail'));

const DIR = '/code/widgets';
const NOT_FOUND = 'not-found';
const git = { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] };
const answer = (data) => ({ code: 0, stderr: '', stdout: JSON.stringify({ data }) });
const withPullRequest = (pullRequest) => answer({ repository: { pullRequest } });

/** gh stand-in: `reply(args, n)` gives { stdout, stderr, code }; n counts the calls. */
function setup(reply) {
  const calls = [];
  pr.init({
    git,
    runGh: async (args, opts = {}) => {
      calls.push(args);
      return reply(args, calls.length, opts);
    },
  });
  return calls;
}

test('a team with no slug or name, and a user with no login, are named by what is left of them', () => {
  const list = detail.reviewers({ reviewRequests: { nodes: [{ requestedReviewer: { __typename: 'Team' } }, { requestedReviewer: { __typename: 'Team', slug: 'core' } }, { requestedReviewer: { __typename: 'User' } }] } });
  assert.deepEqual(
    list.map((who) => [who.kind, who.login, who.name, who.avatar ?? null]),
    [
      ['team', '', '', null],
      ['team', 'core', 'core', null],
      ['user', 'ghost', 'ghost', null],
    ],
  );
});

test('a review with no state or date and an event with no date are read with what GitHub gave', () => {
  const review = detail.timelineItem({ __typename: 'PullRequestReview' });
  assert.deepEqual([review.state, review.submittedAt], ['COMMENTED', null]);
  assert.equal(detail.timelineItem({ __typename: 'HeadRefDeletedEvent' }).createdAt, null);
});

test('the commits of a pull request come over pages, with what a commit lacks left empty', async () => {
  const pages = [
    withPullRequest({
      commits: { totalCount: 4, nodes: [null, { commit: null }, { commit: { oid: 'abcdef0123456789' } }, { commit: { messageHeadline: 'no id' } }, { commit: { oid: 'b1', abbreviatedOid: 'b1', messageHeadline: 'two', author: { name: 'Name Only' } } }], pageInfo: { hasNextPage: true, endCursor: 'c1' } },
    }),
    withPullRequest({ commits: { totalCount: 4, nodes: [{ commit: { oid: 'c3', author: { user: { login: 'dev', avatarUrl: 'a' } }, statusCheckRollup: { state: 'SUCCESS' } } }], pageInfo: { hasNextPage: true } } }),
  ];
  setup((args, n) => pages[n - 1]);
  const result = await detail.commits(DIR, { number: 7 });
  assert.deepEqual(
    result.commits.map((c) => [c.oid, c.short, c.headline, c.author, c.avatar, c.checks]),
    [
      ['abcdef0123456789', 'abcdef0', '', 'unknown', null, null],
      [undefined, '', 'no id', 'unknown', null, null],
      ['b1', 'b1', 'two', 'Name Only', null, null],
      ['c3', 'c3', '', 'dev', 'a', 'SUCCESS'],
    ],
  );
  assert.deepEqual([result.totalCount, result.truncated], [4, true]);
});

test('the commits of a pull request that is not a number, is not there, or has no commits in the answer, or that GitHub refuses, are a failure or an empty list', async () => {
  assert.equal((await detail.commits(DIR, { number: 'x' })).code, 'bad-request');
  setup(() => ({ code: 1, stderr: 'HTTP 502 Bad Gateway', stdout: '' }));
  assert.equal((await detail.commits(DIR, { number: 7 })).code, 'gh-failed');
  setup(() => withPullRequest(null));
  assert.equal((await detail.commits(DIR, { number: 7 })).code, NOT_FOUND);
  setup(() => withPullRequest({}));
  assert.deepEqual(await detail.commits(DIR, { number: 7 }), { ok: true, number: 7, commits: [], totalCount: 0, truncated: false });
});

test('the checks of a pull request come over pages, and with no rollup, no contexts or no head there is less to show', async () => {
  assert.equal((await detail.checks(DIR, { number: 'x' })).code, 'bad-request');
  setup(() => withPullRequest(null));
  assert.equal((await detail.checks(DIR, { number: 7 })).code, NOT_FOUND);
  const rollup = (extra, state) => ({ headRefOid: extra, commits: { nodes: [{ commit: { statusCheckRollup: state === undefined ? {} : { state, contexts: { nodes: [{ __typename: 'StatusContext', context: `ci-${extra}`, state: 'SUCCESS' }], pageInfo: { hasNextPage: true, endCursor: `c-${extra}` } } } } }] } });
  const last = { commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS', contexts: { nodes: [{ __typename: 'StatusContext', context: 'ci-last', state: 'SUCCESS' }] } } } }] } };
  const pages = [withPullRequest(rollup('h1', 'PENDING')), withPullRequest(last)];
  setup((args, n) => pages[n - 1]);
  const result = await detail.checks(DIR, { number: 7 });
  assert.deepEqual([result.headOid, result.rollup, result.checks.map((c) => c.name), result.truncated], ['h1', 'SUCCESS', ['ci-h1', 'ci-last'], false]);
  setup(() => withPullRequest(rollup('h2')));
  const bare = await detail.checks(DIR, { number: 7 });
  assert.deepEqual([bare.headOid, bare.rollup, bare.checks], ['h2', null, []]);
  setup(() => withPullRequest({ commits: { nodes: [{ commit: { statusCheckRollup: { state: null } } }] } }));
  assert.deepEqual([(await detail.checks(DIR, { number: 7 })).rollup, (await detail.checks(DIR, { number: 7 })).truncated], [null, false]);
});

test('of two runs that started together, the one with an id wins over the one without', () => {
  const run = (id) => ({ kind: 'run', group: 'ci', name: 'build', event: 'push', startedAt: 'T', id });
  assert.deepEqual(
    detail.latestChecks([run(null), run(5)]).map((check) => check.id),
    [5],
  );
});

test('a log has its timestamps when asked, none when there is no log, and is read again with escape sequences when gh asks for them', async () => {
  assert.deepEqual(detail.cleanLog(undefined), { text: '', truncated: false });
  assert.equal(detail.cleanLog('2026-01-01T10:00:00Z hello', 1000, { timestamps: true }).text, '2026-01-01T10:00:00Z hello');
  const target = { host: 'github.com', owner: 'acme', repo: 'widgets' };
  const replies = [
    { code: 1, stdout: 'try --allow-escape-sequences' },
    { code: 0, stdout: 'second' },
    { code: 1, stderr: 'try --allow-escape-sequences' },
    { code: 0, stdout: 'again' },
  ];
  const calls = setup((args, n) => replies[n - 1]);
  assert.equal((await detail.readLog(target, 'some/path')).stdout, 'second');
  assert.equal((await detail.readLog(target, 'some/path')).stdout, 'again');
  assert.equal(calls.length, 4);
  setup(() => ({ code: 1, stderr: 'gh: Not Found (HTTP 404)', stdout: '' }));
  assert.match((await detail.jobLog(DIR, { jobId: 5 })).error, /no log of this job/);
});

test('without a GitHub remote there is no commit file, no log, no file viewed and no preview', async () => {
  pr.init({ git: { remoteList: async () => [], configListIncludes: async () => [] }, runGh: async () => ({}) });
  const code = (result) => result.code;
  assert.deepEqual([code(await detail.commitFiles(DIR, { sha: 'c'.repeat(40) })), code(await detail.jobLog(DIR, { jobId: 5 })), code(await detail.viewed(DIR, { number: 7 })), code(await detail.renderMarkdown(DIR, { text: 'text' }))], ['no-github-remote', 'no-github-remote', 'no-github-remote', 'no-github-remote']);
  setup(() => ({ code: 1, stderr: 'HTTP 502 Bad Gateway', stdout: '' }));
  assert.equal((await detail.commitFiles(DIR, { sha: 'c'.repeat(40) })).code, 'gh-failed');
  assert.equal((await detail.renderMarkdown(DIR, { text: 'text' })).code, 'gh-failed');
});

test('the files viewed of a pull request come with what is missing left out, or are a failure', async () => {
  assert.equal((await detail.viewed(DIR, { number: 'x' })).code, 'bad-request');
  setup(() => ({ code: 1, stderr: 'HTTP 502 Bad Gateway', stdout: '' }));
  assert.equal((await detail.viewed(DIR, { number: 7 })).code, 'gh-failed');
  setup(() => withPullRequest(null));
  assert.equal((await detail.viewed(DIR, { number: 7 })).code, NOT_FOUND);
  setup(() => withPullRequest({}));
  assert.deepEqual(await detail.viewed(DIR, { number: 7 }), { ok: true, number: 7, viewed: {} });
});

test('the branches of a repository are what GitHub lists, with null names left out and the default one first', async () => {
  setup(() => answer({ repository: {} }));
  assert.deepEqual(await detail.branches(DIR), { ok: true, defaultBranch: null, branches: [], totalCount: 0 });
  setup(() => answer({ repository: { refs: { totalCount: 2, nodes: [null, { name: '' }, { name: 'feature' }] }, defaultBranchRef: { name: 'main' } } }));
  assert.deepEqual((await detail.branches(DIR)).branches, ['main', 'feature']);
  setup(() => answer({ repository: { refs: {}, defaultBranchRef: null } }));
  assert.deepEqual((await detail.branches(DIR, { query: 'x' })).branches, []);
});

test('labels and users are offered with what GitHub leaves out left empty, and only for a search that is not too long', async () => {
  assert.equal((await detail.candidates(DIR, { kind: 'labels', query: 'x'.repeat(201) })).code, 'bad-request');
  setup(() => ({ code: 1, stderr: 'HTTP 502 Bad Gateway', stdout: '' }));
  assert.equal((await detail.candidates(DIR, { kind: 'labels' })).code, 'gh-failed');
  setup(() => answer({ repository: {} }));
  assert.deepEqual(await detail.candidates(DIR, { kind: 'labels' }), { ok: true, kind: 'labels', items: [], totalCount: 0 });
  setup(() => answer({ repository: { labels: { nodes: [null, { id: 'L1', name: 'bug' }] }, assignableUsers: { nodes: [{ id: 'U1', login: 'dev' }] } } }));
  assert.deepEqual((await detail.candidates(DIR, { kind: 'labels' })).items, [{ id: 'L1', name: 'bug', color: '', description: '' }]);
  assert.deepEqual((await detail.candidates(DIR, { kind: 'users' })).items, [{ id: 'U1', login: 'dev', name: '', avatar: null }]);
});

test('a conversation whose timeline and threads are missing from the answer is an empty one', async () => {
  setup(() => withPullRequest({ id: 'P1', number: 7 }));
  const conversation = await detail.conversation(DIR, { number: 7 });
  assert.deepEqual([conversation.ok, conversation.timeline.items, conversation.timeline.totalCount, conversation.threads], [true, [], 0, []]);
  const next = await detail.conversation(DIR, { number: 7, after: 'c1' });
  assert.deepEqual([next.timeline.items, next.pr, next.threads], [[], undefined, undefined]);
});
