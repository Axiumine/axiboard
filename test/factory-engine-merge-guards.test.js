// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What guards a merge the engine makes alone (src/main/factory/engine-finish.ts): one merge at a time into a base branch,
// the base protection read again right before the merge, and what the user is told when GitHub or git refuses.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig, HEAD } = require('../testing/factory-engine-rig');

const url = (n) => `https://example.test/pull/${n}`;
const merging = (seq, over = {}) => ({
  seq, stage: 'merging', level: 'merge', round: 1, worktree: `/wt/job${seq}`, branch: `job/00${seq}-job`, pr: { number: 6 + seq, url: url(6 + seq) }, ...over,
});
const view = (number, state, over = {}) => ({ number, url: url(number), state, isDraft: false, headRefOid: HEAD, baseRefName: 'main', mergeable: 'MERGEABLE', mergeCommit: null, ...over });

function rig(over = {}) {
  const h = createRig();
  h.enable({ level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z', ...over });
  return h;
}

/** A GitHub that shows each pull request open until `mergePr` is called for it. */
function github(h) {
  const merged = new Set();
  h.deps.github.prView = async (repo, number) => view(number, merged.has(number) ? 'MERGED' : 'OPEN');
  h.deps.github.mergePr = async (repo, number) => { h.calls.push(['mergePr', repo, number]); merged.add(number); };
  return merged;
}

test('two jobs that merge into the same base branch merge one after the other, the second on top of the first', async () => {
  const h = rig({ concurrency: 2 });
  github(h);
  const order = [];
  let active = 0;
  let peak = 0;
  h.state.gate = async ({ job }) => {
    active += 1;
    peak = Math.max(peak, active);
    order.push(`gate ${job.id}`);
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    active -= 1;
    return { report: { pass: true, exitCode: 0, seconds: 1, commit: HEAD, protected: [], scriptsChanged: false, logTail: '' }, log: 'ok\n' };
  };
  const mergePr = h.deps.github.mergePr;
  h.deps.github.mergePr = async (repo, number, head) => { order.push(`merge ${number}`); return mergePr(repo, number, head); };
  h.job(merging(1));
  h.job(merging(2));
  await h.settle();
  assert.equal(h.stage('001-job'), 'merged');
  assert.equal(h.stage('002-job'), 'merged');
  assert.equal(peak, 1, 'the checks of the two jobs never ran together');
  assert.deepEqual(order, ['gate 001-job', 'merge 7', 'gate 002-job', 'merge 8']);
  h.cleanup();
});

test('two jobs that merge into different base branches or folders do not wait for each other', async () => {
  const h = rig({ concurrency: 2 });
  github(h);
  let active = 0;
  let peak = 0;
  h.state.gate = async () => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    active -= 1;
    return { report: { pass: true, exitCode: 0, seconds: 1, commit: HEAD, protected: [], scriptsChanged: false, logTail: '' }, log: 'ok\n' };
  };
  h.job(merging(1));
  h.job(merging(2, { baseBranch: 'release' }));
  h.deps.github.prView = async (repo, number) => view(number, h.names('mergePr').some((call) => call[2] === number) ? 'MERGED' : 'OPEN', number === 8 ? { baseRefName: 'release' } : {});
  await h.settle();
  assert.equal(h.stage('001-job'), 'merged');
  assert.equal(h.stage('002-job'), 'merged');
  assert.equal(peak, 2);
  h.cleanup();
});
