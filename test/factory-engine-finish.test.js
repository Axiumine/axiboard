// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The end of a factory job (src/main/factory/engine-finish.ts): the merge the engine makes, what follows a merge, the
// jobs stacked on a merged one and the check of pull requests that people merged.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig, HEAD } = require('../testing/factory-engine-rig');

const PR = { number: 7, url: 'https://example.test/pull/7' };
const MERGING = { stage: 'merging', level: 'merge', round: 1, worktree: '/wt/job', branch: 'job/001-job', pr: PR };
const view = (state, over = {}) => ({ number: 7, url: PR.url, state, isDraft: false, headRefOid: HEAD, baseRefName: 'main', mergeable: 'MERGEABLE', ...over });

/** prView answers from a list, then keeps the last answer. */
function views(h, ...answers) {
  const queue = [...answers];
  h.deps.github.prView = async (repo, number) => {
    h.calls.push(['prView', repo, number]);
    return queue.length > 1 ? queue.shift() : queue[0];
  };
}

/** Pull request 7 is merged and any other is open. */
function seven(h) {
  h.deps.github.prView = async (repo, number) => {
    h.calls.push(['prView', repo, number]);
    return view(number === 7 ? 'MERGED' : 'OPEN', { number });
  };
}

function rigWithMerge() {
  const h = createRig();
  h.enable({ level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z' });
  return h;
}

test('the engine merges: it syncs with the base, gates again, pushes and merges the pushed commit', async () => {
  const h = rigWithMerge();
  // The first look is the check of pull requests at the first tick; the step's own look is the second.
  views(h, view('OPEN'), view('OPEN', { isDraft: true }), view('OPEN'), view('MERGED'));
  h.job({ ...MERGING, item: h.item('todo:t1') });
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'merged');
  assert.ok(job.endedAt);
  assert.equal(job.worktree, undefined);
  assert.deepEqual(h.names('fetch'), [['fetch', '/repo', ['main']]]);
  assert.deepEqual(h.names('merge'), [['merge', '/wt/job', 'origin/main', { keep: true }]]);
  assert.deepEqual(h.names('runGate'), [['runGate', '001-job', 'merge']]);
  assert.equal(h.deps.files.read(h.P, '001-job', 'round-1/merge-checks.log'), 'all good\n');
  assert.deepEqual(h.names('push'), [['push', '/wt/job', 'job/001-job']]);
  assert.deepEqual(h.names('markReady'), [['markReady', 'o/r', 7]], 'the draft is made ready before the merge');
  assert.deepEqual(h.names('mergePr'), [['mergePr', 'o/r', 7, HEAD]]);
  assert.deepEqual(h.names('sleep'), [], 'GitHub showed the commit at once');
  assert.deepEqual(h.names('removeWorktree'), [['removeWorktree', '/repo', '/wt/job', { deleteBranch: 'job/001-job' }]]);
  assert.deepEqual(h.names('planOps'), [['planOps', 'p1', [{ op: 'set_done', id: 't1', done: true }]]]);
  assert.deepEqual(h.notices(), ['merged-alone|Merged by itself into main: Item t1. Pull request #7. Nobody read it before it was merged. No test changed with it. To undo it, run git revert -m 1 on the merge commit of the pull request.']);
  assert.deepEqual(
    h.names('notify').map((call) => call[1]),
    ['p1'],
    'one notice for the merge',
  );
  h.cleanup();
});

test('a pull request that is merged already ends the job without a sync, a gate or a merge', async () => {
  const h = rigWithMerge();
  views(h, view('OPEN'), view('MERGED'));
  h.job({ ...MERGING, item: h.item('issue:4') });
  await h.settle();
  assert.equal(h.stage('001-job'), 'merged');
  assert.deepEqual(h.names('merge'), []);
  assert.deepEqual(h.names('runGate'), []);
  assert.deepEqual(h.names('mergePr'), []);
  assert.deepEqual(h.names('planOps'), [], 'an issue closes with its pull request');
  h.cleanup();
});

test('a merge that cannot go through waits for a person with the reason', async () => {
  const cases = [
    {
      name: 'conflict',
      setup: (h) => {
        views(h, view('OPEN'));
        h.deps.gitOps.merge = async () => ({ ok: false, conflict: 'CONFLICT in a.ts' });
      },
      question: 'Merging main into the branch has conflicts. The details are in merge-conflict.log.',
    },
    {
      name: 'checks fail after the sync',
      setup: (h) => {
        views(h, view('OPEN'));
        // The two rounds a job gets for its merge are used up: with one left the builder gets the log.
        h.deps.store.saveJob({ ...h.get('001-job'), recovery: { mergeRounds: 2 } });
        h.state.gate = () => ({ report: { pass: false, exitCode: 2, seconds: 1, commit: HEAD, protected: [], scriptsChanged: false, logTail: '' }, log: 'bad\n' });
      },
      question: 'The checks fail after merging main into the branch (exit code 2).',
    },
    {
      name: 'head differs',
      setup: (h) => {
        views(h, view('OPEN'), view('OPEN', { headRefOid: 'b'.repeat(40) }));
      },
      question: 'GitHub does not show the commit that was pushed as the head of the pull request.',
    },
    {
      name: 'not merged',
      setup: (h) => {
        views(h, view('OPEN'));
      },
      question: 'GitHub did not merge the pull request.',
    },
  ];
  for (const { name, setup, question } of cases) {
    const h = rigWithMerge();
    h.job(MERGING);
    setup(h);
    await h.settle();
    const job = h.get('001-job');
    assert.equal(job.stage, 'needs-human', name);
    assert.equal(job.humanReason, 'merge', name);
    assert.equal(job.question, question, name);
    assert.equal(h.names('removeWorktree').length, 0, name);
    h.cleanup();
  }
});

test('the words of git about a conflict go to a file of the job, never into the question', async () => {
  const h = rigWithMerge();
  views(h, view('OPEN'));
  h.deps.gitOps.merge = async () => ({ ok: false, conflict: `CONFLICT in /Users/me/repo/a.ts ${'x'.repeat(1000)}` });
  h.job(MERGING);
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.question, 'Merging main into the branch has conflicts. The details are in merge-conflict.log.');
  assert.equal(h.deps.files.read(h.P, job.id, 'merge-conflict.log'), `CONFLICT in /Users/me/repo/a.ts ${'x'.repeat(1000)}\n`);
  h.cleanup();
});

test('a merge step with no pull request, or without GitHub, is an error to retry', async () => {
  const h = rigWithMerge();
  h.job({ ...MERGING, pr: undefined });
  await h.settle();
  assert.equal(h.get('001-job').question, 'There is no pull request to merge.');
  assert.equal(h.get('001-job').humanReason, 'error');
  h.cleanup();

  const local = rigWithMerge();
  local.state.repo = null;
  local.job(MERGING);
  await local.settle();
  assert.equal(local.get('001-job').question, 'There is no pull request to merge.');
  local.cleanup();
});

test('the plan entry of a merged job is ticked, and a refusal of the plan is logged', async () => {
  const h = rigWithMerge();
  views(h, view('MERGED'));
  h.deps.planOps = (projectId, ops) => {
    h.calls.push(['planOps', projectId, ops]);
    return { error: 'No such entry.' };
  };
  h.job({ ...MERGING, item: h.item('plan:ph1', { planKind: 'phase' }) });
  await h.settle();
  assert.equal(h.stage('001-job'), 'merged');
  assert.deepEqual(h.names('planOps')[0][2], [{ op: 'set_done', id: 'ph1', done: true }]);
  assert.deepEqual(h.logs(), ['factory: plan ph1: No such entry.']);
  h.cleanup();
});

test('a worktree that cannot be removed after the merge is logged, and a branch that stays is too', async () => {
  const h = rigWithMerge();
  views(h, view('MERGED'));
  h.deps.gitOps.removeWorktree = async () => ({ branchError: 'branch is checked out' });
  h.job(MERGING);
  await h.settle();
  assert.deepEqual(h.logs(), ['factory: branch job/001-job: branch is checked out']);
  h.cleanup();

  const failing = rigWithMerge();
  views(failing, view('MERGED'));
  failing.deps.gitOps.removeWorktree = async () => {
    throw new Error('busy');
  };
  failing.job(MERGING);
  await failing.settle();
  assert.equal(failing.stage('001-job'), 'merged');
  assert.deepEqual(failing.logs(), ['factory: remove /wt/job: busy']);
  failing.cleanup();
});

test('a pull request that people merged ends its job, within five minutes of looking again', async () => {
  const h = createRig();
  h.enable();
  views(h, view('OPEN'));
  h.job({ stage: 'pr-ready', round: 1, worktree: '/wt/job', branch: 'job/001-job', pr: PR, item: h.item('todo:t1') });
  await h.settle();
  assert.equal(h.names('prView').length, 1);
  await h.settle();
  assert.equal(h.names('prView').length, 1, 'not looked at again within five minutes');
  h.clock.t += 5 * 60 * 1000;
  views(h, view('MERGED'));
  await h.settle();
  assert.equal(h.names('prView').length, 2);
  const job = h.get('001-job');
  assert.equal(job.stage, 'merged');
  assert.equal(job.worktree, undefined);
  assert.deepEqual(h.names('removeWorktree').length, 1);
  assert.deepEqual(h.notices(), ['merged|Merged: Item t1']);
  h.cleanup();
});

test('the check for merged pull requests skips jobs without one, finished ones and running ones, and logs a failure', async () => {
  const h = createRig();
  h.enable({ concurrency: 3 });
  views(h, view('OPEN'));
  h.job({ seq: 1, stage: 'pr-ready' });
  h.job({ seq: 2, stage: 'rejected', pr: PR });
  h.job({ seq: 3, stage: 'needs-human', humanReason: 'blocked', question: 'q' });
  const gate = h.gate();
  h.deps.stages.impl.build = async () => {
    await gate.promise;
    throw new Error('cut');
  };
  h.job({ seq: 4, stage: 'build', round: 1, worktree: '/wt/d', branch: 'job/004-job', pr: PR });
  await h.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    h.names('prView').map((c) => c[2]),
    [7],
    'only the job with a pull request that is open',
  );
  h.clock.t += 6 * 60 * 1000;
  views(h, view('MERGED'));
  await h.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.names('prView').length, 1, 'its step runs: it is not looked at');
  assert.equal(h.stage('004-job'), 'build');
  gate.release();
  await h.settle();
  h.cleanup();

  const local = createRig();
  local.state.repo = null;
  local.enable();
  views(local, view('MERGED'));
  local.job({ stage: 'pr-ready', pr: PR });
  await local.settle();
  assert.equal(local.stage('001-job'), 'pr-ready');
  assert.equal(local.names('prView').length, 0);
  local.cleanup();

  const failing = createRig();
  failing.enable();
  failing.deps.github.prView = async () => {
    throw new Error('rate limited');
  };
  failing.job({ stage: 'pr-ready', pr: PR });
  await failing.settle();
  assert.deepEqual(failing.logs(), ['factory: pull request of 001-job: rate limited']);
  assert.equal(failing.stage('001-job'), 'pr-ready');
  failing.cleanup();
});

test('jobs stacked on a merged job move onto the base branch', async () => {
  const h = rigWithMerge();
  h.enable({ concurrency: 3, level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z' });
  seven(h);
  h.job({ seq: 1, ...MERGING });
  h.job({ seq: 2, stage: 'pr-ready', worktree: '/wt/child', branch: 'job/002-job', pr: { number: 8, url: 'u' }, parentJobId: '001-job', baseBranch: 'main' });
  h.job({ seq: 3, stage: 'pr-ready', parentJobId: '001-job' });
  h.job({ seq: 4, stage: 'queued', resumeStage: 'spec', parentJobId: '001-job' });
  h.job({ seq: 5, stage: 'rejected', parentJobId: '001-job' });
  h.job({ seq: 6, stage: 'pr-ready', parentJobId: '005-job' });
  await h.settle();
  assert.equal(h.stage('001-job'), 'merged');
  const child = h.get('002-job');
  assert.equal(child.parentJobId, undefined);
  assert.equal(child.stage, 'pr-ready');
  assert.deepEqual(h.names('editBase'), [['editBase', 'o/r', 8, 'main']]);
  assert.deepEqual(h.names('merge'), [['merge', '/wt/child', 'origin/main', { keep: true }]]);
  assert.deepEqual(h.names('push')[0], ['push', '/wt/child', 'job/002-job']);
  assert.equal(h.get('003-job').parentJobId, undefined, 'no pull request and no worktree: only the link goes');
  assert.notEqual(h.stage('004-job'), 'queued', 'a waiting job goes on once its parent is merged');
  assert.equal(h.get('005-job').parentJobId, '001-job', 'a closed job is left as it is');
  assert.equal(h.get('006-job').parentJobId, '005-job', 'its parent is not merged');
  h.cleanup();
});

test('a job that merges alone and was left at its pull request because of its parent goes on to the merge once the parent is merged', async () => {
  const h = rigWithMerge();
  h.enable({ concurrency: 3, level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z' });
  seven(h);
  h.job({ seq: 1, ...MERGING });
  h.job({ seq: 2, stage: 'pr-ready', level: 'merge', worktree: '/wt/child', branch: 'job/002-job', pr: { number: 8, url: 'u' }, parentJobId: '001-job', baseBranch: 'main', question: 'Stacked.' });
  await h.settle();
  const events = h.store
    .events(h.P, '002-job', 200)
    .filter(({ kind }) => kind === 'rebase')
    .map(({ data }) => [data.from, data.to]);
  assert.deepEqual(events, [['pr-ready', 'merging']]);
  assert.notEqual(h.get('002-job').question, 'Stacked.');
  h.cleanup();
});

test('a stacked job with work that was not checked moves onto the base branch without being sent', async () => {
  const h = rigWithMerge();
  h.enable({ concurrency: 1, level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z' });
  seven(h);
  h.job({ seq: 1, ...MERGING });
  h.job({ seq: 2, stage: 'needs-human', humanReason: 'gate', worktree: '/wt/child', branch: 'job/002-job', pr: { number: 8, url: 'u' }, parentJobId: '001-job', baseBranch: 'main' });
  await h.settle();
  assert.equal(h.get('002-job').parentJobId, undefined);
  assert.deepEqual(h.names('merge').filter(([, dir]) => dir === '/wt/child').length, 1);
  assert.deepEqual(
    h.names('push').filter(([, dir]) => dir === '/wt/child'),
    [],
  );
  h.cleanup();
});

test('a stacked job that conflicts with the base goes to a person, and one that is running waits for its step to end', async () => {
  const h = rigWithMerge();
  h.enable({ concurrency: 3, level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z' });
  seven(h);
  h.deps.gitOps.merge = async (dir) => (dir === '/wt/child' ? { ok: false, conflict: 'CONFLICT in b.ts' } : { ok: true });
  h.job({ seq: 1, ...MERGING });
  h.job({ seq: 2, stage: 'pr-ready', worktree: '/wt/child', branch: 'job/002-job', pr: { number: 8, url: 'u' }, parentJobId: '001-job' });
  await h.settle();
  const child = h.get('002-job');
  assert.equal(child.stage, 'needs-human');
  assert.equal(child.humanReason, 'merge');
  assert.equal(child.question, 'Merging main into the branch has conflicts. The details are in merge-conflict.log.');
  assert.equal(h.deps.files.read(h.P, '002-job', 'merge-conflict.log'), 'CONFLICT in b.ts\n');
  assert.equal(child.parentJobId, undefined);
  assert.deepEqual(h.names('push'), []);
  h.cleanup();

  const busy = rigWithMerge();
  busy.enable({ concurrency: 3, level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z' });
  views(busy, view('OPEN'));
  const gate = busy.gate();
  busy.deps.stages.impl.review = async () => {
    await gate.promise;
    return { outcome: { stage: 'review', changes: [] }, outputs: {}, costUsd: 0 };
  };
  busy.job({ seq: 1, stage: 'pr-ready', pr: PR });
  busy.job({ seq: 2, stage: 'review', round: 1, worktree: '/wt/child', branch: 'job/002-job', pr: { number: 8, url: 'u' }, parentJobId: '001-job' });
  await busy.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  busy.clock.t += 6 * 60 * 1000;
  seven(busy);
  await busy.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(busy.stage('001-job'), 'merged');
  assert.equal(busy.get('002-job').parentJobId, '001-job', 'its review runs in the worktree: it is moved later');
  assert.deepEqual(busy.names('merge'), []);
  gate.release();
  await busy.settle();
  assert.equal(busy.get('002-job').parentJobId, undefined);
  assert.deepEqual(busy.names('merge').length, 1);
  busy.cleanup();
});

test('a stacked job in local mode only loses its link', async () => {
  const h = createRig();
  h.state.repo = null;
  h.enable({ concurrency: 3 });
  h.job({ seq: 1, stage: 'merged' });
  h.job({ seq: 2, stage: 'pr-ready', worktree: '/wt/child', branch: 'job/002-job', parentJobId: '001-job' });
  await h.settle();
  assert.equal(h.get('002-job').parentJobId, undefined);
  assert.deepEqual(h.names('merge'), []);
  assert.deepEqual(h.names('editBase'), []);
  h.cleanup();
});

test('the merge step pushes under the job id when the job has no branch name', async () => {
  const h = rigWithMerge();
  views(h, view('OPEN'), view('OPEN'), view('OPEN'), view('MERGED'));
  h.job({ ...MERGING, branch: undefined });
  await h.settle();
  assert.deepEqual(h.names('push'), [['push', '/wt/job', 'job/001-job']]);
  h.cleanup();
});
