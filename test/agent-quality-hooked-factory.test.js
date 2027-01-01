// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the software factory asks of the reviews and roles of a project (agents/quality/hooks.ts): a merge it makes
// alone waits for the review the project asks, and a reviewer is told the instructions of the agent bound to it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig, HEAD } = require('../testing/factory-engine-rig');
const { setup, ok, makeJob, REVIEW } = require('./helpers/factory-stages-world');
const paths = require('../testing/paths');

const { connectQuality } = require(paths.file('src/main/agents/quality/hooks.ts'));

const url = 'https://example.test/pull/7';
const job = { seq: 1, stage: 'merging', level: 'merge', round: 1, worktree: '/wt/job1', branch: 'job/001-job', pr: { number: 7, url } };

function engine() {
  const h = createRig();
  h.enable({ level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z' });
  let merged = false;
  h.deps.github.prView = async () => ({ number: 7, url, state: merged ? 'MERGED' : 'OPEN', isDraft: false, headRefOid: HEAD, baseRefName: 'main', mergeable: 'MERGEABLE', mergeCommit: null });
  h.deps.github.mergePr = async () => {
    h.calls.push(['mergePr']);
    merged = true;
  };
  h.job(job);
  return h;
}

test('a merge the factory makes alone is left to the person while the review is missing', async () => {
  const asked = [];
  connectQuality({
    landingRefusal: async (request) => {
      asked.push(request);
      return 'No pass yet.';
    },
  });
  const h = engine();
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.equal(h.get('001-job').question, 'No pass yet.');
  assert.deepEqual(h.names('mergePr'), []);
  assert.deepEqual(asked, [{ projectId: h.get('001-job').projectId, folder: '/wt/job1', commit: HEAD, target: 'main' }]);
  h.cleanup();
});

test('with the review passed the factory merges', async () => {
  connectQuality({ landingRefusal: async () => null });
  const h = engine();
  await h.settle();
  assert.equal(h.stage('001-job'), 'merged');
  assert.equal(h.names('mergePr').length, 1);
  h.cleanup();
});

test('each reviewer of the factory is told the agent the user bound to its role', async () => {
  connectQuality({ factoryText: (projectId, role) => `\n\nALSO ${projectId} ${role}` });
  const { stages, specs } = setup({ answers: () => ok(REVIEW) });
  await stages.review(makeJob({ stage: 'review', reviewers: { code: 'sonnet', security: 'opus' } }));
  assert.equal(specs.length, 2);
  for (const spec of specs) assert.match(spec.prompt, /\n\nALSO p1 (code|security)$/);
  assert.notEqual(specs[0].prompt.slice(-10), specs[1].prompt.slice(-10));
});
