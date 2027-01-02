// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/gitlab-ci-model.ts: why a job failed, in words.
const test = require('node:test');
const assert = require('node:assert/strict');
const { failureWords } = require('../shared/src/gitlab-ci-model.ts');

test('why a job failed is said in words of their own, also for a reason that is not known', () => {
  assert.equal(failureWords('script_failure'), 'The job script failed.');
  assert.equal(failureWords('api_failure'), 'The job failed: api failure.');
});
