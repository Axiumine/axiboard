// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the engine puts right by itself instead of stopping (engine-merge.ts, engine-rounds.ts): a conflict and failed
// checks go back to the builder, a merge waits for the checks on GitHub, a criterion that is not met is a round.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig, HEAD } = require('../testing/factory-engine-rig');

const MINUTE = 60_000;
const TREE = { worktree: '/wt/job', branch: 'job/001-job', round: 1, roundLimit: 3 };
const MERGING = { ...TREE, stage: 'merging', level: 'merge', pr: { number: 7, url: 'u' }, reviewers: {} };

/** A rig whose jobs may merge alone, and a pull request that is merged once it is asked for. */
function mergeRig(over = {}) {
  const h = createRig();
  h.enable({ autonomy: 'merge', level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z', ...over });
  let merged = false;
  h.deps.github.prView = async () => ({ number: 7, url: 'u', state: merged ? 'MERGED' : 'OPEN', isDraft: false, headRefOid: HEAD, baseRefName: 'main', mergeable: 'MERGEABLE', mergeCommit: merged ? 'c'.repeat(40) : null });
  const ask = h.deps.github.mergePr;
  h.deps.github.mergePr = async (...args) => {
    await ask(...args);
    merged = true;
  };
  return h;
}

const checks = (state, failed = [], commit = HEAD) => ({ state, commit, failed });
const inputsOf = (h) => {
  const inputs = [];
  const { build } = h.deps.stages.impl;
  h.deps.stages.impl.build = async (job, input) => {
    inputs.push({ round: job.round, ...input });
    return build(job, input);
  };
  return inputs;
};
/** Lets `minutes` go by, a look of the engine each. */
async function pass(h, minutes) {
  for (let i = 0; i < minutes; i += 1) {
    h.clock.t += MINUTE;
    await h.settle();
  }
}

test('a merge waits for the checks of the pull request, without a new sync or gate at each look, and then goes through', async () => {
  const h = mergeRig();
  let answer = checks('pending');
  h.deps.github.prChecks = async () => answer;
  h.job(MERGING);
  await h.settle();
  const waiting = h.get('001-job');
  assert.deepEqual([waiting.stage, waiting.waitsFor, waiting.recovery.awaiting.commit], ['merging', 'checks', HEAD]);
  await pass(h, 3);
  assert.equal(h.names('runGate').length, 1, 'the gate ran once for the commit');
  assert.equal(h.names('mergePr').length, 0);
  assert.equal(h.events('001-job').filter((kind) => kind === 'waits-for-checks').length, 1);
  answer = checks('pass');
  await pass(h, 1);
  assert.equal(h.stage('001-job'), 'merged');
  assert.deepEqual(
    h.names('mergePr').map((call) => call[3]),
    [HEAD],
  );
  assert.equal(h.get('001-job').recovery.awaiting, undefined);
  h.cleanup();
});

test('while a merge waits for its checks no other job merges into the same branch, and its slot is free for other work', async () => {
  const h = mergeRig({ concurrency: 1 });
  h.deps.github.prChecks = async () => checks('pending');
  h.job(MERGING);
  await h.settle();
  h.job({ ...MERGING, seq: 2, worktree: '/wt/2', branch: 'job/002-job', pr: { number: 8, url: 'u' } });
  h.job({ seq: 3, level: 'spec' });
  await h.settle();
  assert.equal(h.get('002-job').waitsFor, undefined);
  assert.equal(h.names('runGate').length, 1);
  assert.equal(h.stage('003-job'), 'needs-human', 'its spec is ready to be read');
  h.cleanup();
});

test('checks that do not end within the time of the rules leave the merge to the person', async () => {
  const h = mergeRig({ rules: { checksWaitMinutes: 5 } });
  h.deps.github.prChecks = async () => checks('pending');
  h.job(MERGING);
  await h.settle();
  await pass(h, 6);
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.humanReason, job.question], ['needs-human', 'merge', 'The checks of the pull request did not end within 5 minutes.']);
  h.cleanup();
});

test('a commit with no check gets a minute for one to start, a head GitHub shows late is waited for, and a base branch that moves is synced again', async () => {
  const h = mergeRig();
  const answers = [checks('pass', [], 'b'.repeat(40)), checks('none'), checks('none')];
  h.deps.github.prChecks = async () => answers.shift() ?? checks('none');
  h.job(MERGING);
  await h.settle();
  assert.equal(h.stage('001-job'), 'merging');
  // The base branch moved: the same wait goes on, over a new sync.
  let base = 'r2';
  h.deps.gitOps.remoteHead = async () => base;
  const resolve = h.deps.gitOps.resolveRef;
  h.deps.gitOps.resolveRef = async (dir, ref) => (ref.startsWith('refs/remotes/') ? base : resolve(dir, ref));
  await pass(h, 1);
  assert.equal(h.stage('001-job'), 'merged');
  assert.equal(h.names('runGate').length, 2);
  base = 'r3';
  h.cleanup();
});

test('a commit pushed after the base branch moved has a minute of its own for a check to start, however long the job waits', async () => {
  const h = mergeRig();
  let head = HEAD;
  let answer = checks('pending');
  h.deps.github.prChecks = async () => ({ ...answer, commit: head });
  h.deps.gitOps.head = async () => head;
  const resolve = h.deps.gitOps.resolveRef;
  h.deps.gitOps.resolveRef = async (dir, ref) => (ref.startsWith('refs/heads/job/') ? head : resolve(dir, ref));
  const view = h.deps.github.prView;
  h.deps.github.prView = async (...args) => ({ ...(await view(...args)), headRefOid: head });
  h.job(MERGING);
  await h.settle();
  await pass(h, 3);
  const { since } = h.get('001-job').recovery.awaiting;
  head = 'd'.repeat(40);
  answer = checks('none');
  await pass(h, 1);
  const { awaiting } = h.get('001-job').recovery;
  assert.deepEqual([h.stage('001-job'), h.names('mergePr').length, awaiting.commit, awaiting.since], ['merging', 0, head, since], 'no check has started yet');
  await pass(h, 1);
  assert.equal(h.stage('001-job'), 'merged');
  h.cleanup();
});

test('a pull request with no check waits a minute for one, and a wait found at a restart is looked at once', async () => {
  const h = mergeRig();
  h.deps.github.prChecks = async () => checks('none');
  h.job(MERGING);
  await h.settle();
  assert.deepEqual([h.stage('001-job'), h.names('mergePr').length], ['merging', 0]);
  await pass(h, 1);
  assert.equal(h.stage('001-job'), 'merged');
  h.cleanup();

  const again = mergeRig();
  again.deps.github.prChecks = async () => checks('pass');
  again.job({ ...MERGING, waitsFor: 'checks', recovery: { awaiting: { commit: HEAD, from: new Date(again.clock.t).toISOString(), base: 'r1', since: new Date(again.clock.t).toISOString() } } });
  await again.settle();
  assert.equal(again.stage('001-job'), 'merged');
  again.cleanup();
});

test('checks that fail on the pull request give the builder their logs, and the merge is asked for again after its round', async () => {
  const h = mergeRig();
  const failed = [
    { name: 'test', url: 'https://x/actions/runs/1/job/2' },
    { name: 'nightly', url: 'https://x/n' },
  ];
  const answers = [checks('fail', failed)];
  h.deps.github.prChecks = async () => answers.shift() ?? checks('pass');
  h.deps.github.failingChecks = async () => ['nightly'];
  h.deps.github.checkLog = async () => 'AssertionError: 1 !== 2';
  h.job(MERGING);
  await h.settle();
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.round, job.recovery.mergeRounds], ['merged', 2, 1]);
  const asked = h.deps.files.read(h.P, job.id, 'round-1/review-merge.md');
  assert.match(asked, /CHANGES/);
  assert.match(asked, /Checks fail on the pull request: test\./);
  assert.doesNotMatch(asked, /nightly/, 'a check that fails on the base branch too is not of this job');
  assert.match(h.deps.files.read(h.P, job.id, 'round-1/pr-checks.log'), /## test\nAssertionError/);
  h.cleanup();
});

test('checks that fail on the base branch too do not hold the merge, and a log GitHub does not give is no reason to stop', async () => {
  const same = mergeRig();
  same.deps.github.prChecks = async () => checks('fail', [{ name: 'nightly', url: 'https://x/n' }]);
  same.deps.github.failingChecks = async () => ['nightly'];
  same.job(MERGING);
  await same.settle();
  assert.equal(same.stage('001-job'), 'merged');
  same.cleanup();

  const h = mergeRig();
  h.deps.github.prChecks = async () =>
    checks('fail', [
      { name: 'a', url: 'x' },
      { name: 'b', url: 'x' },
    ]);
  h.deps.github.checkLog = async () => {
    throw new Error('gone');
  };
  h.job({ ...MERGING, recovery: { mergeRounds: 2 } });
  await h.settle();
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.question], ['needs-human', 'Checks fail on the pull request: a, b.']);
  assert.equal(h.deps.files.read(h.P, job.id, 'round-1/pr-checks.log'), 'GitHub gave no log.\n');
  h.cleanup();
});

test('GitHub refusing a merge for a check that did not start is a wait', async () => {
  const h = mergeRig();
  const ask = h.deps.github.mergePr;
  let refused = false;
  h.deps.github.mergePr = async (...args) => {
    if (refused) return ask(...args);
    refused = true;
    throw new Error('gh pr merge failed: GraphQL: Required status check "ci" is expected. (mergePullRequest)');
  };
  h.job(MERGING);
  await h.settle();
  assert.equal(h.get('001-job').waitsFor, 'checks');
  await pass(h, 1);
  assert.equal(h.stage('001-job'), 'merged');
  h.cleanup();
});

test('a conflict with the base branch is left for the builder, who gets the files and finishes the merge', async () => {
  const h = mergeRig();
  const inputs = inputsOf(h);
  let open = null;
  let conflicts = 1;
  h.deps.gitOps.merge = async (dir, ref, options) => {
    if (conflicts === 0) return { ok: true };
    conflicts -= 1;
    assert.deepEqual(options, { keep: true });
    open = ['src/a.ts'];
    return { ok: false, conflict: 'CONFLICT (content): src/a.ts', files: open };
  };
  h.deps.gitOps.openMerge = async () => open;
  const { build } = h.deps.stages.impl;
  h.deps.stages.impl.build = async (job, input) => {
    open = null;
    return build(job, input);
  };
  h.job(MERGING);
  await h.settle();
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.round, job.recovery.mergeRounds], ['merged', 2, 1]);
  assert.deepEqual(
    inputs.map(({ round, conflict }) => [round, conflict]),
    [[2, ['src/a.ts']]],
  );
  assert.match(h.deps.files.read(h.P, job.id, 'round-1/review-merge.md'), /src\/a\.ts/);
  h.cleanup();
});

test("a conflict past the two rounds, or checks that fail after the sync past them, are a person's", async () => {
  const h = mergeRig();
  const kept = [];
  h.deps.gitOps.merge = async (dir, ref, options) => {
    kept.push(options.keep);
    return { ok: false, conflict: 'CONFLICT' };
  };
  h.job({ ...MERGING, recovery: { mergeRounds: 2 } });
  await h.settle();
  assert.deepEqual([h.stage('001-job'), h.get('001-job').humanReason, kept], ['needs-human', 'merge', [false]]);
  h.cleanup();
});

test('checks that fail with the base branch in are a round of the builder', async () => {
  const h = mergeRig();
  const good = h.state.gate;
  let failed = false;
  h.state.gate = ({ purpose }) => {
    if (purpose !== 'merge' || failed) return good();
    failed = true;
    return { report: { ...good().report, pass: false, exitCode: 1 }, log: 'broken by main\n' };
  };
  h.job(MERGING);
  await h.settle();
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.round], ['merged', 2]);
  assert.match(h.deps.files.read(h.P, job.id, 'round-1/review-merge.md'), /merge-checks\.log/);
  h.cleanup();
});

test('a build that leaves the merge open is not ready', async () => {
  const h = createRig();
  h.enable();
  let open = ['a.ts'];
  h.deps.gitOps.openMerge = async () => open;
  let builds = 0;
  const { build } = h.deps.stages.impl;
  h.deps.stages.impl.build = async (job, input) => {
    builds += 1;
    open = builds === 2 ? null : open;
    return build(job, input);
  };
  h.job({ ...TREE, stage: 'build', reviewers: {} });
  await h.settle();
  assert.deepEqual([h.stage('001-job'), h.get('001-job').round], ['pr-ready', 2]);
  assert.match(h.deps.files.read(h.P, '001-job', 'round-1/checks.md'), /The merge that is open in the worktree is not finished/);
  h.cleanup();
});

test('a stacked job whose parent conflicts gets the conflict in its own build', async () => {
  const h = createRig();
  h.enable();
  const inputs = inputsOf(h);
  h.job({ ...TREE, stage: 'pr-ready' });
  h.job({ ...TREE, seq: 2, stage: 'build', worktree: '/wt/2', branch: 'job/002-job', parentJobId: '001-job', reviewers: {} });
  let open = null;
  h.deps.gitOps.merge = async () => {
    open = ['a.ts'];
    return { ok: false, conflict: 'CONFLICT', files: open };
  };
  h.deps.gitOps.openMerge = async () => open;
  const { build } = h.deps.stages.impl;
  h.deps.stages.impl.build = async (job, input) => {
    open = null;
    h.deps.gitOps.merge = async () => ({ ok: true });
    return build(job, input);
  };
  await h.settle();
  const job = h.get('002-job');
  assert.equal(job.recovery.mergeRounds, 1);
  assert.deepEqual(inputs[0].conflict, ['a.ts']);
  h.cleanup();
});

test('a stacked job whose parent was merged takes a conflict with the base branch as a round, and one that waits for a person does not', async () => {
  const conflict = async (dir, ref, { keep }) => (keep ? { ok: false, conflict: 'CONFLICT', files: ['a.ts'] } : { ok: false, conflict: 'CONFLICT' });
  for (const [stage, expected] of [
    ['pr-ready', { stage: 'build', round: 2 }],
    ['build', { stage: 'build', round: 1 }],
    ['needs-human', { stage: 'needs-human', round: 1 }],
  ]) {
    const h = createRig();
    h.enable();
    const wait = h.gate();
    h.deps.stages.impl.build = async () => {
      await wait.promise;
      throw new Error('not looked at');
    };
    h.deps.gitOps.merge = conflict;
    h.job({ ...TREE, stage: 'merged' });
    h.job({ ...TREE, seq: 2, stage, worktree: '/wt/2', branch: 'job/002-job', parentJobId: '001-job', pr: { number: 8, url: 'u' }, ...(stage === 'needs-human' ? { humanReason: 'escalation' } : {}) });
    await h.engine.tick();
    const job = h.get('002-job');
    assert.deepEqual({ stage: job.stage, round: job.round }, expected, stage);
    assert.equal(job.parentJobId, undefined);
    wait.release();
    h.cleanup();
  }
});

const UNMET = { criterion: 'The list is sorted', met: false, evidence: 'not done', how: 'the list is not sorted' };

test('a builder that says a criterion is not met is not ready, and the last round says so to the person', async () => {
  const h = createRig();
  h.enable();
  const { build } = h.deps.stages.impl;
  h.deps.stages.impl.build = async (job, input) => {
    const res = await build(job, input);
    return { ...res, output: { ...res.output, acceptance: [UNMET] } };
  };
  h.job({ ...TREE, stage: 'build', roundLimit: 2 });
  await h.settle();
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.humanReason, job.round], ['needs-human', 'gate', 2]);
  assert.match(job.question, /acceptance criteria are still not met/);
  assert.match(h.deps.files.read(h.P, job.id, 'round-1/checks.md'), /An acceptance criterion is not met: The list is sorted \(not done\)/);
  assert.equal(h.names('runGate').length, 0);
  h.cleanup();
});

test('an approval with a criterion that is not met goes back to the builder, and to the person when no round is left', async () => {
  const h = createRig();
  h.enable();
  const { approve } = h.deps.stages.impl;
  h.deps.stages.impl.approve = async (job) => {
    const res = await approve(job);
    return { ...res, output: { ...res.output, acceptance: job.round === 1 ? [UNMET] : [] } };
  };
  h.job({ ...TREE, stage: 'approve', reviewers: {} });
  await h.settle();
  assert.deepEqual([h.stage('001-job'), h.get('001-job').round], ['pr-ready', 2]);
  assert.match(h.deps.files.read(h.P, '001-job', 'round-1/review-approver.md'), /The list is sorted[\s\S]*Not met: the list is not sorted/);
  h.job({ ...TREE, seq: 2, stage: 'approve', roundLimit: 1, reviewers: {} });
  await h.settle();
  const job = h.get('002-job');
  assert.deepEqual([job.stage, job.humanReason, job.question], ['needs-human', 'rounds', 'Acceptance criteria are not met after the last round: The list is sorted.']);
  h.cleanup();
});

test('the engine says how much is under way, and a project that is paused no longer counts its waits', async () => {
  const said = [];
  const h = mergeRig();
  h.deps.onRunning = (steps) => said.push(steps);
  h.deps.github.prChecks = async () => checks('pending');
  h.job(MERGING);
  await h.settle();
  assert.ok(said.includes(1));
  assert.equal(said.at(-1), 1, 'a merge that waits for its checks counts');
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  assert.equal(said.at(-1), 0);
  h.job({ ...MERGING, seq: 2, worktree: '/wt/2', branch: 'job/002-job' });
  await h.settle();
  assert.equal(said.at(-1), 1);
  h.enable({ autonomy: 'merge', level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z', paused: true });
  await h.engine.tick();
  assert.equal(said.at(-1), 0);
  h.cleanup();
});
