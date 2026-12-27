// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/pull-request-detail.ts that test/pull-request-detail.test.js leaves out: the events of a timeline
// with the commits that moved, the review that was dismissed and the branch that went; gh that fails to run while the files
// of a commit, a job's log or a markdown preview are read; and the latest of two runs of a check that started together.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const pr = require(srcPaths.file('pull-requests'));
const detail = require(srcPaths.file('pull-request-detail'));

const DIR = '/code/widgets';

/** gh stand-in: `answer(args, opts)` gives { stdout, stderr, code }, or throws. */
function setup(answer) {
  pr.init({
    git: { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] },
    runGh: async (args, opts = {}) => answer(args, opts),
  });
}

const event = (typename, extra = {}) => ({ __typename: typename, createdAt: '2026-01-02T13:00:00Z', actor: { login: 'dev-one' }, ...extra });

test('a force push, a dismissed review, a branch that went and one that came back are events of the timeline', () => {
  assert.deepEqual(detail.timelineItem(event('HeadRefForcePushedEvent', { beforeCommit: { abbreviatedOid: 'aaaaaaa' }, afterCommit: { abbreviatedOid: 'bbbbbbb' } })), { kind: 'event', type: 'force-pushed', actor: 'dev-one', createdAt: '2026-01-02T13:00:00Z', from: 'aaaaaaa', to: 'bbbbbbb' });
  const lost = detail.timelineItem(event('HeadRefForcePushedEvent', { beforeCommit: null, afterCommit: null }));
  assert.deepEqual([lost.from, lost.to], ['', '']);
  assert.deepEqual(detail.timelineItem(event('ReviewDismissedEvent', { review: { author: { login: 'dev-two' } }, dismissalMessage: 'Outdated' })), { kind: 'event', type: 'review-dismissed', actor: 'dev-one', createdAt: '2026-01-02T13:00:00Z', subject: 'dev-two', message: 'Outdated' });
  assert.equal(detail.timelineItem(event('ReviewDismissedEvent', { review: null })).message, '');
  assert.equal(detail.timelineItem(event('HeadRefDeletedEvent', { headRefName: 'feature' })).to, 'feature');
  assert.equal(detail.timelineItem(event('HeadRefDeletedEvent')).to, '');
  assert.equal(detail.timelineItem(event('NotAnEvent')), null);
});

test('gh that cannot run is a failure, for the files of a commit, the log of a job and the preview of a text', async () => {
  const sha = 'c'.repeat(40);
  setup(async () => {
    throw Object.assign(new Error('gh is gone'), { code: 'gh-failed' });
  });
  assert.deepEqual(await detail.commitFiles(DIR, { sha }), { error: 'gh is gone', code: 'gh-failed' });
  assert.deepEqual(await detail.jobLog(DIR, { jobId: 12 }), { error: 'gh is gone', code: 'gh-failed' });
  assert.deepEqual(await detail.renderMarkdown(DIR, { text: 'a **text**' }), { error: 'gh is gone', code: 'gh-failed' });
});

test('a log that cannot be read for another reason than being missing says why', async () => {
  setup(async () => ({ code: 1, stderr: 'gh: HTTP 500: server error', stdout: '' }));
  const failed = await detail.jobLog(DIR, { jobId: 12 });
  assert.equal(failed.code, 'gh-failed');
  assert.match(failed.error, /HTTP 500/);
  assert.equal(detail.MAX_LOG_BYTES > 0, true);
});

test('of two runs of a check that started at the same time, the later one stays', () => {
  const run = (id, conclusion) => ({ kind: 'check-run', group: 'ci', name: 'build', event: 'push', startedAt: '2026-01-01T10:00:00Z', id, conclusion });
  assert.deepEqual(
    detail.latestChecks([run(5, 'failure'), run(9, 'success'), run(7, 'neutral')]).map((check) => check.id),
    [9],
  );
  assert.deepEqual(
    detail.latestChecks([run(9, 'success'), run(5, 'failure')]).map((check) => check.id),
    [9],
  );
  assert.deepEqual(
    detail
      .latestChecks([
        { ...run(1, 'x'), startedAt: undefined },
        { ...run(2, 'y'), startedAt: undefined },
      ])
      .map((check) => check.id),
    [2],
  );
});

test('the queries are text GitHub reads, and the kinds of timeline item are a list', () => {
  for (const query of [detail.CONVERSATION_QUERY, detail.COMMITS_QUERY, detail.CHECKS_QUERY]) assert.match(query, /^\s*query/);
  assert.ok(Array.isArray(detail.TIMELINE_TYPES) || detail.TIMELINE_TYPES instanceof Set || typeof detail.TIMELINE_TYPES === 'string');
});
