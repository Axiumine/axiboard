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
    runGh: async () => { throw Object.assign(new Error('gh is gone'), { code: 'gh-failed' }); },
  });
  assert.deepEqual(await edits.edit('/code/widgets', { kind: 'rerun-job', jobId: 12 }), { error: 'gh is gone', code: 'gh-failed' });
});

test('the reactions, the reasons to hide, the events of a review and the ways to update a branch are lists of names', () => {
  assert.deepEqual(edits.REACTIONS.slice(0, 2), ['THUMBS_UP', 'THUMBS_DOWN']);
  assert.ok(edits.HIDE_REASONS.includes('SPAM'));
  assert.deepEqual(edits.REVIEW_EVENTS, ['COMMENT', 'APPROVE', 'REQUEST_CHANGES']);
  assert.deepEqual(edits.UPDATE_METHODS, ['MERGE', 'REBASE']);
});
