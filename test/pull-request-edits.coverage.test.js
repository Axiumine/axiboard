// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/pull-request-edits.ts that test/pull-request-edits.test.js leaves out: gh that cannot run for a
// change that goes through REST, and the lists of what a change can be.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const pr = require(srcPaths.file('pull-requests'));
const edits = require(srcPaths.file('pull-request-edits'));

test('gh that cannot run for a re-run is a failure, not a throw', async () => {
  pr.init({
    git: { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] },
    runGh: async () => {
      throw Object.assign(new Error('gh is gone'), { code: 'gh-failed' });
    },
  });
  assert.deepEqual(await edits.edit('/code/widgets', { kind: 'rerun-job', jobId: 12 }), { error: 'gh is gone', code: 'gh-failed' });
});

test('the reactions, the reasons to hide, the events of a review and the ways to update a branch are lists of names', () => {
  assert.deepEqual(edits.REACTIONS.slice(0, 2), ['THUMBS_UP', 'THUMBS_DOWN']);
  assert.ok(edits.HIDE_REASONS.includes('SPAM'));
  assert.deepEqual(edits.REVIEW_EVENTS, ['COMMENT', 'APPROVE', 'REQUEST_CHANGES']);
  assert.deepEqual(edits.UPDATE_METHODS, ['MERGE', 'REBASE']);
});

const HEAD = 'b'.repeat(40);

function recordGraphql() {
  const calls = [];
  pr.init({
    git: { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] },
    runGh: async (args, opts = {}) => {
      calls.push(JSON.parse(opts.input));
      return { code: 0, stderr: '', stdout: JSON.stringify({ data: { done: { clientMutationId: null } } }) };
    },
  });
  return calls;
}

test('an approval that submits a pending review sends no text, and a merge of the base into the branch says so', async () => {
  const calls = recordGraphql();
  const approved = await edits.edit('/code/widgets', { kind: 'review', pullRequestId: 'PR_7', event: 'APPROVE', pendingReviewId: 'PRR_9' });
  assert.equal(approved.message, 'Review submitted: approved.');
  assert.deepEqual(calls[0].variables, { pendingReviewId: 'PRR_9', event: 'APPROVE', body: null });
  const merged = await edits.edit('/code/widgets', { kind: 'update-branch', pullRequestId: 'PR_7', headOid: HEAD, method: 'MERGE' });
  assert.equal(merged.message, 'The base is merged into the branch.');
  assert.equal(calls[1].variables.method, 'MERGE');
});

test('labels and assignees need something to add or to remove, and say so before gh runs', () => {
  for (const kind of ['labels', 'assignees']) {
    assert.deepEqual(edits.checkParams({ kind, pullRequestId: 'PR_7', add: [], remove: [] }), { error: 'Nothing to change.' });
    assert.equal(edits.checkParams({ kind, pullRequestId: 'PR_7', add: ['X_1'], remove: [] }).fields.add[0], 'X_1');
    assert.equal(edits.checkParams({ kind, pullRequestId: 'PR_7', add: [], remove: ['X_1'] }).fields.remove[0], 'X_1');
  }
});
