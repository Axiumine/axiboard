// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Jobs that wait for other jobs (src/main/factory/engine-wait.ts, with the steps and the queue that use it): stacked pull
// requests (at most 3 deep, one open parent at a time, the parent's branch merged into the child before each build round,
// a parent that ended) and jobs that expect to change the same paths.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const ACCEPT = (dependsOn) => async () => ({
  outcome: { stage: 'intake', decision: 'ACCEPT' },
  output: { decision: 'ACCEPT', risk: 'low', surfaces: [], dependsOn },
  costUsd: 0,
});
const tick = () => new Promise((resolve) => setImmediate(resolve));

function rig(patch = {}) {
  const h = createRig();
  h.enable({ concurrency: 3, ...patch });
  return h;
}

/** An open job with a branch and a pull request, as a parent. */
function parent(h, seq, extra = {}) {
  const id = `${String(seq).padStart(3, '0')}-job`;
  return h.job({ seq, item: h.item(`todo:p${seq}`), stage: 'pr-ready', worktree: `/wt/${seq}`, branch: `job/${id}`, pr: { number: seq, url: 'u' }, ...extra });
}

test('a job that depends on two open jobs waits, linked to none, until only one is open', async () => {
  const h = rig();
  parent(h, 1, { stage: 'build', round: 1 });
  parent(h, 2, { stage: 'build', round: 1 });
  h.deps.stages.impl.build = async () => {
    await new Promise(() => undefined);
  };
  h.deps.stages.impl.intake = ACCEPT(['todo:p1', 'todo:p2']);
  h.job({ seq: 3, stage: 'intake' });
  await h.engine.tick();
  await tick();
  const waiting = h.get('003-job');
  assert.equal(waiting.stage, 'queued');
  assert.equal(waiting.resumeStage, 'spec');
  assert.equal(waiting.parentJobId, undefined);
  assert.deepEqual(waiting.dependsOn, ['todo:p1', 'todo:p2']);
  await h.engine.tick();
  assert.equal(h.stage('003-job'), 'queued', 'both are still open');
  h.deps.store.saveJob({ ...h.get('001-job'), stage: 'merged' });
  await h.engine.tick();
  assert.equal(h.stage('003-job'), 'queued', 'the one that is left is still being built');
  h.deps.store.saveJob({ ...h.get('002-job'), stage: 'pr-ready' });
  await h.engine.tick();
  await tick();
  const going = h.get('003-job');
  assert.notEqual(going.stage, 'queued');
  assert.equal(going.parentJobId, '002-job', 'it is stacked on the one that is left');
});

test('a job whose dependencies are all done goes on with no parent', async () => {
  const h = rig();
  h.job({ seq: 1, item: h.item('todo:p1'), stage: 'merged' });
  h.job({ seq: 2, stage: 'queued', resumeStage: 'spec', dependsOn: ['todo:p1'] });
  await h.settle();
  assert.equal(h.get('002-job').parentJobId, undefined);
  assert.equal(h.stage('002-job'), 'pr-ready');
});

test('a chain of three jobs is the longest: a fourth waits for the last one to be merged', async () => {
  const h = rig();
  parent(h, 1);
  parent(h, 2, { parentJobId: '001-job' });
  parent(h, 3, { parentJobId: '002-job' });
  h.deps.stages.impl.intake = ACCEPT(['todo:p3']);
  h.job({ seq: 4, stage: 'intake' });
  await h.engine.tick();
  await tick();
  const waiting = h.get('004-job');
  assert.equal(waiting.stage, 'queued', 'a parent at pr-ready is not enough');
  assert.equal(waiting.parentJobId, '003-job');
  await h.engine.tick();
  assert.equal(h.stage('004-job'), 'queued');
  h.deps.store.saveJob({ ...h.get('003-job'), stage: 'merged' });
  await h.settle();
  assert.notEqual(h.stage('004-job'), 'queued');
  assert.deepEqual(h.names('addWorktree').at(-1)[1].startPoint, 'origin/main', 'not stacked: the parent is merged');
});

test('a chain of two is not too long, and a loop of parents does not hang the count', async () => {
  const h = rig();
  parent(h, 1);
  parent(h, 2, { parentJobId: '001-job' });
  h.deps.stages.impl.intake = ACCEPT(['todo:p2']);
  h.job({ seq: 3, stage: 'intake' });
  await h.settle();
  assert.equal(h.get('003-job').parentJobId, '002-job');
  assert.equal(h.names('addWorktree').at(-1)[1].startPoint, 'origin/job/002-job');

  const loop = rig();
  parent(loop, 1, { parentJobId: '002-job' });
  parent(loop, 2, { parentJobId: '001-job' });
  loop.job({ seq: 3, stage: 'queued', resumeStage: 'spec', parentJobId: '001-job' });
  await loop.settle();
  assert.notEqual(loop.stage('003-job'), 'queued');
});

test('a job past the queue whose parent was rejected or stopped goes to a person at its next step, for every step', async () => {
  for (const stage of ['spec', 'build', 'gate', 'review', 'approve', 'merging']) {
    for (const ended of ['rejected', 'stopped']) {
      const h = rig();
      h.job({ seq: 1, item: h.item('todo:p1'), stage: ended, branch: 'job/001-job' });
      h.job({ seq: 2, stage, level: 'merge', round: 1, worktree: '/wt/2', branch: 'job/002-job', pr: { number: 2, url: 'u' }, parentJobId: '001-job' });
      await h.settle();
      const job = h.get('002-job');
      assert.equal(job.stage, 'needs-human', `${stage} ${ended}`);
      assert.equal(job.humanReason, 'dependency');
      assert.equal(job.question, `The job this one is stacked on was ${ended}: Item p1.`);
      assert.equal(job.parentJobId, undefined, 'the next step does not find it again');
      assert.deepEqual(h.names('stage:build'), []);
      h.cleanup();
    }
  }
});

test('before each build round of a stacked job the branch of its parent is merged into its own', async () => {
  const h = rig();
  parent(h, 1);
  h.job({ seq: 2, stage: 'build', round: 1, worktree: '/wt/2', branch: 'job/002-job', parentJobId: '001-job' });
  await h.settle();
  assert.deepEqual(h.names('fetch')[0], ['fetch', '/repo', ['job/001-job']]);
  assert.deepEqual(h.names('merge')[0], ['merge', '/wt/2', 'origin/job/001-job', { keep: true }]);
  assert.equal(h.stage('002-job'), 'pr-ready');
  h.cleanup();
});

test('a parent branch that conflicts sends the child to a person, with the details in a file', async () => {
  const h = rig();
  parent(h, 1);
  h.deps.gitOps.merge = async () => ({ ok: false, conflict: 'CONFLICT in /Users/me/repo/a.ts' });
  h.job({ seq: 2, stage: 'build', round: 1, worktree: '/wt/2', branch: 'job/002-job', parentJobId: '001-job' });
  await h.settle();
  const job = h.get('002-job');
  assert.equal(job.stage, 'needs-human');
  assert.equal(job.humanReason, 'merge');
  assert.match(job.question, /^The branch of the job this one is stacked on has changes that conflict with this branch\./);
  assert.ok(!job.question.includes('/Users'));
  assert.equal(h.deps.files.read(h.P, '002-job', 'merge-conflict.log'), 'CONFLICT in /Users/me/repo/a.ts\n');
  assert.deepEqual(h.names('stage:build'), []);
  assert.equal(h.notices().at(-1), `needs-human|Needs your decision: ${job.question}`, 'a conflict at build time is not told as a merge that needs the person');
  h.cleanup();
});

test('in local mode the parent branch is merged as it is, and a parent with no branch name is left out', async () => {
  const local = rig();
  local.state.repo = null;
  local.state.preflight = () => ({ ok: true, local: true, maxLevel: 'pr', repo: null, items: [] });
  parent(local, 1);
  local.job({ seq: 2, stage: 'build', round: 1, worktree: '/wt/2', branch: 'job/002-job', parentJobId: '001-job' });
  await local.settle();
  assert.deepEqual(local.names('merge')[0], ['merge', '/wt/2', 'job/001-job', { keep: true }]);
  assert.deepEqual(local.names('fetch'), []);
  local.cleanup();

  const bare = rig();
  parent(bare, 1, { branch: undefined });
  bare.job({ seq: 2, stage: 'build', round: 1, worktree: '/wt/2', branch: 'job/002-job', parentJobId: '001-job' });
  await bare.settle();
  assert.deepEqual(bare.names('merge'), []);
  bare.cleanup();
});

test('the paths the spec expects are saved on the job', async () => {
  const h = rig();
  h.deps.stages.impl.spec = async () => ({ outcome: { stage: 'spec' }, output: { touches: ['src/a.ts', 'docs'] }, costUsd: 0 });
  h.job({ stage: 'spec' });
  await h.settle();
  assert.deepEqual(h.get('001-job').touches, ['src/a.ts', 'docs']);
});

test('a job whose paths overlap with a job that is building waits, and goes on when that job leaves the building stages', async () => {
  const h = rig();
  const hold = h.gate();
  h.deps.stages.impl.review = async () => {
    await hold.promise;
    return { outcome: { stage: 'review', changes: [] }, outputs: {}, costUsd: 0 };
  };
  h.deps.stages.impl.spec = async () => ({ outcome: { stage: 'spec' }, output: { touches: ['src/a'] }, costUsd: 0 });
  h.job({ seq: 1, item: h.item('todo:a'), stage: 'review', round: 1, worktree: '/wt/1', branch: 'job/001-job', touches: ['./src/a/b.ts'] });
  h.job({ seq: 2, item: h.item('todo:b'), stage: 'spec', round: 1, roundLimit: 3, worktree: '/wt/2', branch: 'job/002-job' });
  await h.engine.tick();
  await tick();
  await h.engine.tick();
  await tick();
  const waiting = h.get('002-job');
  assert.equal(waiting.stage, 'queued');
  assert.equal(waiting.resumeStage, 'build');
  assert.equal(waiting.round, 1);
  assert.equal(waiting.roundLimit, 3);
  assert.deepEqual(waiting.touches, ['src/a']);
  assert.equal(h.names('stage:build').length, 0);
  hold.release();
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.equal(h.stage('002-job'), 'pr-ready');
  assert.equal(h.names('stage:build').length, 1, 'it built after the other one left');
  assert.equal(h.get('002-job').round, 1);
});

test('paths that only look alike, an empty list or a job outside the building stages do not hold a job back', async () => {
  const cases = [
    ['a longer name', ['src/ab'], 'build'],
    ['the other way round', ['src/a/b/c.ts'], 'build'],
    ['no paths', [], 'build'],
    ['a folder written as a glob', ['src/a/**'], 'build'],
    ['not building', ['src/a'], 'needs-human'],
    ['the root', ['/', '.'], 'build'],
    ['no list at all', undefined, 'build'],
  ];
  const waits = [];
  for (const [name, touches, stage] of cases) {
    const h = rig();
    h.deps.stages.impl.spec = async () => ({ outcome: { stage: 'spec' }, output: { touches: ['src/a'] }, costUsd: 0 });
    h.deps.stages.impl.build = () => new Promise(() => undefined);
    h.job({ seq: 1, item: h.item('todo:a'), stage, humanReason: stage === 'needs-human' ? 'blocked' : undefined, question: stage === 'needs-human' ? 'q' : undefined, round: 1, worktree: '/wt/1', branch: 'job/001-job', touches });
    h.job({ seq: 2, item: h.item('todo:b'), stage: 'spec', round: 1, worktree: '/wt/2', branch: 'job/002-job' });
    await h.engine.tick();
    await tick();
    waits.push([name, h.stage('002-job') === 'queued' || h.get('002-job').resumeStage === 'build']);
    h.cleanup();
  }
  assert.deepEqual(waits, [
    ['a longer name', false],
    ['the other way round', true],
    ['no paths', false],
    ['a folder written as a glob', true],
    ['not building', false],
    ['the root', false],
    ['no list at all', false],
  ]);
});

test('a spec that waits for approval does not wait for other jobs', async () => {
  const h = rig({ level: 'spec' });
  h.deps.stages.impl.spec = async () => ({ outcome: { stage: 'spec' }, output: { touches: ['src/a'] }, costUsd: 0 });
  h.job({ seq: 1, item: h.item('todo:a'), stage: 'gate', round: 1, worktree: '/wt/1', branch: 'job/001-job', touches: ['src/a'] });
  h.job({ seq: 2, item: h.item('todo:b'), level: 'spec', stage: 'spec', round: 0, worktree: '/wt/2', branch: 'job/002-job' });
  await h.engine.tick();
  await tick();
  assert.equal(h.stage('002-job'), 'needs-human');
  assert.equal(h.get('002-job').humanReason, 'spec-review');
});

test('a waiting job whose parent is not in the store stays queued, and one whose parent ended goes to a person', async () => {
  const h = rig();
  h.job({ seq: 1, stage: 'queued', resumeStage: 'spec', parentJobId: 'ghost' });
  h.job({ seq: 2, item: h.item('todo:p2'), stage: 'rejected' });
  h.job({ seq: 3, stage: 'queued', resumeStage: 'spec', parentJobId: '002-job' });
  await h.engine.tick();
  await tick();
  assert.equal(h.stage('001-job'), 'queued');
  assert.equal(h.stage('003-job'), 'needs-human');
  assert.equal(h.get('003-job').humanReason, 'dependency');
});

test('a job that waits for the building stages and never named paths goes on', async () => {
  const h = rig();
  h.deps.stages.impl.build = () => new Promise(() => undefined);
  h.job({ seq: 1, item: h.item('todo:a'), stage: 'build', round: 1, worktree: '/wt/1', branch: 'job/001-job', touches: ['src/a'] });
  h.job({ seq: 2, item: h.item('todo:b'), stage: 'queued', resumeStage: 'build', round: 1, worktree: '/wt/2', branch: 'job/002-job' });
  await h.engine.tick();
  await tick();
  assert.equal(h.stage('002-job'), 'build');
});

test('a spec a person approves waits for the job that changes the same paths, and goes straight on when no job does', async () => {
  const h = rig();
  const hold = h.gate();
  h.deps.stages.impl.review = async () => {
    await hold.promise;
    return { outcome: { stage: 'review', changes: [] }, outputs: {}, costUsd: 0 };
  };
  h.job({ seq: 1, item: h.item('todo:a'), stage: 'review', round: 1, worktree: '/wt/1', branch: 'job/001-job', touches: ['src/a/b.ts'] });
  const spec = { stage: 'needs-human', humanReason: 'spec-review', question: 'Review the spec.', round: 1, roundLimit: 3 };
  h.job({ seq: 2, item: h.item('todo:b'), worktree: '/wt/2', branch: 'job/002-job', touches: ['src/a'], ...spec });
  h.job({ seq: 3, item: h.item('todo:c'), worktree: '/wt/3', branch: 'job/003-job', touches: ['docs'], ...spec });
  assert.deepEqual(await h.engine.act(h.P, '002-job', { op: 'approve-spec' }), { ok: true });
  const waiting = h.get('002-job');
  assert.deepEqual([waiting.stage, waiting.resumeStage, waiting.round], ['queued', 'build', 1]);
  assert.deepEqual(await h.engine.act(h.P, '003-job', { op: 'approve-spec' }), { ok: true });
  assert.equal(h.stage('003-job'), 'build', 'its paths are free');
  await h.engine.tick();
  await tick();
  assert.equal(h.stage('002-job'), 'queued');
  hold.release();
  await h.settle();
  assert.deepEqual(
    ['001-job', '002-job', '003-job'].map((id) => h.stage(id)),
    ['pr-ready', 'pr-ready', 'pr-ready'],
  );
  h.cleanup();
});

test('a job is stacked only on a job of its own folder: a dependency in another repository is not a parent', async () => {
  const h = rig();
  h.deps.projectFolders = () => ['/repo', '/other'];
  parent(h, 1, { folder: '/other' });
  h.deps.stages.impl.intake = ACCEPT(['todo:p1']);
  h.job({ seq: 2, stage: 'intake', folder: '/repo' });
  await h.engine.tick();
  await tick();
  const going = h.get('002-job');
  assert.equal(going.parentJobId, undefined, 'its branch exists in the other repository only');
  assert.notEqual(going.stage, 'queued');
  assert.equal(
    h.names('fetch').every(([, folder, refs]) => folder !== '/repo' || !refs.some((ref) => ref.startsWith('job/'))),
    true,
  );
  h.cleanup();
});

test('a waiting job counts the open parents of its own folder only', async () => {
  const h = rig();
  h.deps.stages.impl.build = async () => {
    await new Promise(() => undefined);
  };
  parent(h, 1, { folder: '/other', stage: 'build', round: 1 });
  h.job({ seq: 2, stage: 'queued', resumeStage: 'spec', dependsOn: ['todo:p1'], folder: '/repo' });
  await h.engine.tick();
  await tick();
  assert.notEqual(h.stage('002-job'), 'queued', 'nothing in its own repository to wait for');
  h.cleanup();
});

test('jobs on the same paths in different repositories do not wait for each other', async () => {
  const h = rig();
  const hold = h.gate();
  h.deps.stages.impl.review = async () => {
    await hold.promise;
    return { outcome: { stage: 'review', changes: [] }, outputs: {}, costUsd: 0 };
  };
  h.deps.stages.impl.spec = async () => ({ outcome: { stage: 'spec' }, output: { touches: ['src/a'] }, costUsd: 0 });
  h.job({ seq: 1, item: h.item('todo:a'), stage: 'review', round: 1, worktree: '/wt/1', branch: 'job/001-job', touches: ['./src/a/b.ts'], folder: '/other' });
  h.job({ seq: 2, item: h.item('todo:b'), stage: 'spec', round: 1, roundLimit: 3, worktree: '/wt/2', branch: 'job/002-job', folder: '/repo' });
  await h.engine.tick();
  await tick();
  await h.engine.tick();
  await tick();
  assert.notEqual(h.stage('002-job'), 'queued', 'a different repository cannot conflict');
  assert.equal(h.names('stage:build').length, 1);
  hold.release();
  await h.settle();
  h.cleanup();
});
