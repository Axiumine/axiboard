// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The steps of a factory job, from intake to approval (src/main/factory/engine-steps.ts, engine-build.ts, engine-tick.ts),
// in GitHub mode and in local mode.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRig } = require('../testing/factory-engine-rig');

const READY_JOB = { stage: 'build', round: 1, roundLimit: 3, worktree: '/wt/job', branch: 'job/001-job' };
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('an item goes through every stage to a ready pull request on GitHub', async () => {
  const h = createRig();
  h.enable();
  h.item('issue:5', { title: 'Fix the thing', url: 'https://example.test/issues/5' });
  assert.deepEqual(await h.engine.enqueue(h.P, ['issue:5']), { ok: true, jobs: ['001-fix-the-thing'] });
  await h.settle();
  const job = h.get('001-fix-the-thing');
  assert.equal(job.stage, 'pr-ready');
  assert.equal(job.risk, 'medium');
  assert.deepEqual(job.reviewers, { code: 'sonnet' });
  assert.deepEqual(job.reviews, { code: 'PASS' });
  assert.equal(job.gate, 'PASS');
  assert.equal(job.costUsd, 2.5);
  assert.equal(job.builderSessionId, 'session-1');
  assert.deepEqual(job.pr, { number: 7, url: 'https://example.test/pull/7' });
  assert.equal(job.worktree, path.join(h.deps.worktreesRoot, 'p1', job.id));
  assert.equal(job.branch, 'job/001-fix-the-thing');
  assert.equal(job.round, 1);
  assert.equal(job.endedAt, undefined);
  assert.deepEqual(h.names('fetch'), [['fetch', '/repo', ['main']]]);
  assert.deepEqual(h.names('addWorktree')[0][1], { repoDir: '/repo', path: job.worktree, branch: job.branch, startPoint: 'origin/main' });
  assert.deepEqual(h.names('push'), [['push', job.worktree, job.branch]]);
  assert.deepEqual(h.names('createDraftPr'), [['createDraftPr', 'o/r', { base: 'main', head: job.branch, title: 'Spec title', body: 'What changes:\n- one\n\nCloses #5' }]]);
  assert.deepEqual(h.names('markReady'), [['markReady', 'o/r', 7]]);
  assert.deepEqual(h.notices(), ['pr-ready|Pull request ready: Fix the thing']);
  assert.equal(h.deps.files.read(h.P, job.id, 'round-1/checks.md').startsWith('GATE: PASS'), true);
  assert.equal(h.deps.files.read(h.P, job.id, 'round-1/checks.log'), 'all good\n');
  h.cleanup();
});

test('local mode builds to a ready branch: no remote, no push, no pull request, no merge', async () => {
  const h = createRig();
  h.state.repo = null;
  h.state.preflight = () => ({ ok: true, local: true, maxLevel: 'pr', repo: null, items: [] });
  h.enable({ level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z' });
  await h.engine.enqueue(h.P, [h.item('todo:t1').key]);
  await h.settle();
  const job = h.get('001-item-t1');
  assert.equal(job.stage, 'pr-ready');
  assert.equal(job.level, 'merge');
  assert.equal(job.pr, undefined);
  assert.deepEqual(h.names('fetch'), []);
  assert.deepEqual(h.names('push'), []);
  assert.deepEqual(h.names('createDraftPr'), []);
  assert.deepEqual(h.names('markReady'), []);
  assert.deepEqual(h.names('remoteRefs'), []);
  assert.equal(h.names('addWorktree')[0][1].startPoint, 'main');
  assert.deepEqual(h.notices(), ['pr-ready|Branch ready: Item t1. This folder has no GitHub remote, so there is no pull request to merge. Merge the branch yourself.']);
  h.cleanup();
});

test('intake sets the risk, the surfaces and the reviewers it routes', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.intake = async () => ({
    outcome: { stage: 'intake', decision: 'ACCEPT' },
    output: { decision: 'ACCEPT', risk: 'high', surfaces: ['ui', 'security'], dependsOn: ['todo:other'] },
    costUsd: 1,
  });
  h.deps.stages.impl.spec = async () => {
    throw new Error('stop here');
  };
  h.job();
  await h.settle();
  const job = h.get('001-job');
  assert.deepEqual(job.reviewers, { code: 'opus', security: 'opus', ux: 'sonnet', ui: 'sonnet' });
  assert.deepEqual(job.surfaces, ['ui', 'security']);
  assert.deepEqual(job.dependsOn, ['todo:other']);
  assert.equal(job.parentJobId, undefined, 'no open job has that key');
  h.cleanup();
});

test('intake needs information: the questions go to the person, and on an issue to the issue', async () => {
  const needInfo = async () => ({
    outcome: { stage: 'intake', decision: 'NEEDS-INFO', question: '1. Which page?' },
    output: { decision: 'NEEDS-INFO', risk: 'low', surfaces: [], dependsOn: [] },
    costUsd: 0,
  });
  const h = createRig();
  h.enable();
  h.deps.stages.impl.intake = needInfo;
  h.job({ seq: 1, item: h.item('issue:5') });
  h.job({ seq: 2, item: h.item('todo:t2') });
  await h.settle();
  assert.equal(h.stage('001-job'), 'needs-info');
  assert.equal(h.get('001-job').question, '1. Which page?');
  assert.deepEqual(h.names('commentIssue'), [['commentIssue', 'o/r', 5, 'More information is needed before this can be built:\n\n1. Which page?']]);
  assert.deepEqual(h.notices(), ['needs-info|Needs your answer: 1. Which page?', 'needs-info|Needs your answer: 1. Which page?']);
  h.cleanup();

  const odd = createRig();
  odd.enable();
  odd.deps.stages.impl.intake = async () => ({
    outcome: { stage: 'intake', decision: 'NEEDS-INFO', question: 'Ask the Claude team' },
    output: { decision: 'NEEDS-INFO', risk: 'low', surfaces: [], dependsOn: [] },
    costUsd: 0,
  });
  odd.job({ item: odd.item('issue:5') });
  await odd.settle();
  assert.equal(odd.names('commentIssue')[0][3], 'More information is needed before this can be built. Could you add details?');
  odd.cleanup();

  const failing = createRig();
  failing.enable();
  failing.deps.stages.impl.intake = needInfo;
  failing.deps.github.commentIssue = async () => {
    throw new Error('gh is down');
  };
  failing.job({ item: failing.item('issue:5') });
  await failing.settle();
  assert.equal(failing.stage('001-job'), 'needs-info');
  assert.deepEqual(failing.logs(), ['factory: comment on issue 5: gh is down']);
  failing.cleanup();

  const local = createRig();
  local.state.repo = null;
  local.enable();
  local.deps.stages.impl.intake = needInfo;
  local.job({ item: local.item('issue:5') });
  await local.settle();
  assert.deepEqual(local.names('commentIssue'), []);
  local.cleanup();
});

test('intake rejecting an item ends the job and tells the person', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.intake = async () => ({
    outcome: { stage: 'intake', decision: 'REJECT' },
    output: { decision: 'REJECT', risk: 'low', surfaces: [], dependsOn: ['todo:x'], why: 'Resource-abusing software has nothing to do with the scope of this project.' },
    costUsd: 0.2,
  });
  h.job();
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'rejected');
  assert.ok(job.endedAt);
  assert.equal(job.question, 'Resource-abusing software has nothing to do with the scope of this project.', 'the reason of intake stays on the job');
  assert.deepEqual(h.notices(), ['rejected|Rejected: Item t1']);
  h.cleanup();
});

test('the reason of a rejection is cut to 300 characters, loses the paths of the computer and is left out when empty or naming an assistant', async () => {
  const cases = [
    [`${'long '.repeat(100)}end`, (question) => assert.ok(question.length <= 300 && question.endsWith('…'))],
    ['See /Users/someone/project/file.ts for it.', (question) => assert.equal(question, 'See [path] for it.')],
    ['', (question) => assert.equal(question, undefined)],
    ['Written by Claude, an AI assistant.', (question) => assert.equal(question, undefined)],
  ];
  for (const [why, check] of cases) {
    const h = createRig();
    h.enable();
    h.deps.stages.impl.intake = async () => ({ outcome: { stage: 'intake', decision: 'REJECT' }, output: { decision: 'REJECT', risk: 'low', surfaces: [], dependsOn: [], why }, costUsd: 0 });
    h.job();
    await h.settle();
    assert.equal(h.get('001-job').stage, 'rejected');
    check(h.get('001-job').question);
    h.cleanup();
  }
});

test('an accepted job that depends on a job still being built waits for it', async () => {
  const h = createRig();
  h.enable({ concurrency: 3 });
  const parent = h.job({ seq: 1, item: h.item('todo:parent'), ...READY_JOB, pr: { number: 3, url: 'https://example.test/pull/3' } });
  const gate = h.gate();
  h.deps.stages.impl.build = async () => {
    await gate.promise;
    throw new Error('the parent build is cut');
  };
  h.deps.stages.impl.intake = async () => ({
    outcome: { stage: 'intake', decision: 'ACCEPT' },
    output: { decision: 'ACCEPT', risk: 'low', surfaces: [], dependsOn: ['todo:parent', 'todo:unrelated'] },
    costUsd: 0,
  });
  h.job({ seq: 2, stage: 'intake' });
  await h.engine.tick();
  await tick();
  const waiting = h.get('002-job');
  assert.equal(waiting.stage, 'queued');
  assert.equal(waiting.resumeStage, 'spec');
  assert.equal(waiting.parentJobId, parent.id);

  h.deps.store.saveJob({ ...h.get(parent.id), stage: 'pr-ready' });
  h.deps.stages.impl.build = async () => ({ outcome: { stage: 'build', status: 'BLOCKED', blocked: 'wait' }, output: { status: 'BLOCKED' }, costUsd: 0, sessionId: 's' });
  gate.release();
  await h.settle();
  const stacked = h.get('002-job');
  assert.equal(stacked.parentJobId, parent.id);
  assert.deepEqual(h.names('fetch')[0], ['fetch', '/repo', ['main', 'job/001-job']]);
  assert.equal(h.names('addWorktree').at(-1)[1].startPoint, 'origin/job/001-job');
  h.cleanup();
});

test('a job that depends on a ready pull request is stacked on it: its branch and its pull request start from the parent', async () => {
  const h = createRig();
  h.enable({ concurrency: 3 });
  h.job({ seq: 1, item: h.item('todo:parent'), stage: 'pr-ready', worktree: '/wt/p', branch: 'job/001-job', pr: { number: 3, url: 'u' } });
  h.deps.stages.impl.intake = async () => ({
    outcome: { stage: 'intake', decision: 'ACCEPT' },
    output: { decision: 'ACCEPT', risk: 'low', surfaces: [], dependsOn: ['todo:parent'] },
    costUsd: 0,
  });
  h.job({ seq: 2, stage: 'intake', item: h.item('issue:9') });
  await h.settle();
  const child = h.get('002-job');
  assert.equal(child.stage, 'pr-ready');
  assert.equal(child.parentJobId, '001-job');
  assert.equal(h.names('fetch')[0][2].join(), 'main,job/001-job');
  assert.equal(h.names('createDraftPr')[0][2].base, 'job/001-job');
  assert.equal(h.names('createDraftPr')[0][2].body, 'What changes:\n- one\n\nCloses #9\n\nDepends on #3');
  assert.deepEqual(h.names('changes')[0].slice(1), [child.worktree, 'origin/job/001-job']);
  h.cleanup();
});

test('a stacked job in local mode starts from its parent branch', async () => {
  const h = createRig();
  h.state.repo = null;
  h.state.preflight = () => ({ ok: true, local: true, maxLevel: 'pr', repo: null, items: [] });
  h.enable({ concurrency: 3 });
  h.job({ seq: 1, item: h.item('todo:parent'), stage: 'pr-ready', worktree: '/wt/p', branch: 'job/001-job' });
  h.job({ seq: 2, stage: 'spec', parentJobId: '001-job' });
  h.deps.stages.impl.spec = async () => {
    throw new Error('stop');
  };
  await h.settle();
  assert.equal(h.names('addWorktree')[0][1].startPoint, 'job/001-job');
  h.cleanup();
});

test('a folder that fails its preflight keeps jobs out of a worktree, and the answer is cached for ten minutes', async () => {
  const h = createRig();
  h.enable({ concurrency: 1 });
  h.state.preflight = () => ({
    ok: false,
    local: false,
    maxLevel: null,
    repo: 'o/r',
    items: [
      { key: 'gh', ok: true, text: 'gh works' },
      { key: 'checks', ok: false, text: 'No check command is set.' },
      { key: 'claude', ok: false, text: 'claude is not installed.' },
    ],
  });
  h.job({ seq: 1, stage: 'spec' });
  h.job({ seq: 2, stage: 'spec' });
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'needs-human');
  assert.equal(job.humanReason, 'error');
  assert.equal(job.resumeStage, 'spec');
  assert.equal(job.question, 'The folder is not ready for the factory: No check command is set. claude is not installed.');
  assert.equal(job.error, job.question);
  assert.equal(h.names('preflight').length, 1);
  assert.deepEqual(h.names('addWorktree'), []);

  h.state.preflight = () => ({ ok: true, local: false, maxLevel: 'merge', repo: 'o/r', items: [] });
  assert.equal((await h.engine.preflight(h.P, '/repo')).ok, true);
  assert.equal(h.names('preflight').length, 2, 'the preflight asked for by a person is fresh');
  assert.equal((await h.engine.act(h.P, '001-job', { op: 'retry' })).ok, true);
  await h.settle();
  assert.equal(h.names('preflight').length, 2, 'the fresh answer of the person is cached');
  assert.equal(h.stage('001-job'), 'pr-ready');
  h.clock.t += 11 * 60 * 1000;
  assert.equal((await h.engine.act(h.P, '002-job', { op: 'retry' })).ok, true);
  await h.settle();
  assert.equal(h.names('preflight').length, 3, 'an answer older than ten minutes is asked for again');
  assert.equal(h.stage('002-job'), 'pr-ready');
  h.cleanup();
});

test('a worktree whose setup fails is removed again, and the person can retry', async () => {
  for (const failure of [
    async () => ({ error: 'npm ci failed' }),
    async () => {
      throw new Error('no shell');
    },
  ]) {
    const h = createRig();
    h.enable();
    h.deps.setupWorktree = failure;
    h.job({ stage: 'spec' });
    await h.settle();
    const job = h.get('001-job');
    assert.equal(job.stage, 'needs-human');
    assert.equal(job.humanReason, 'error');
    assert.equal(job.worktree, undefined);
    assert.match(job.question, /npm ci failed|no shell/);
    assert.equal(h.names('removeWorktree').length, 1, 'the half-made worktree goes');
    assert.deepEqual(h.names('removeWorktree')[0][3], { deleteBranch: 'job/001-job' });
    h.cleanup();
  }
});

test('a worktree that cannot be removed again is logged', async () => {
  const h = createRig();
  h.enable();
  h.deps.setupWorktree = async () => ({ error: 'broken' });
  h.deps.gitOps.removeWorktree = async () => {
    throw new Error('locked');
  };
  h.job({ stage: 'spec' });
  await h.settle();
  assert.equal(h.logs().filter((l) => l.includes('locked')).length, 1);
  assert.equal(h.stage('001-job'), 'needs-human');
  h.cleanup();
});

test('at level spec the spec waits for the person, who approves it to start the build', async () => {
  const h = createRig();
  h.enable();
  h.job({ stage: 'spec', level: 'spec' });
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.humanReason, 'spec-review');
  assert.equal(job.round, 0);
  await h.engine.act(h.P, '001-job', { op: 'approve-spec' });
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready', 'a spec-level job still ends at the pull request');
  h.cleanup();
});

test('a stage that fails to run, with any kind of error, waits for a person and keeps its cost', async () => {
  const h = createRig();
  h.enable({ concurrency: 3 });
  h.deps.stages.impl.intake = async () => {
    throw Object.assign(new Error('claude exited with 1'), { costUsd: 0.75 });
  };
  h.deps.stages.impl.spec = async () => {
    throw 'a plain string';
  };
  h.deps.stages.impl.review = async () => {
    throw Object.assign(new Error('odd cost'), { costUsd: 'free' });
  };
  h.job({ seq: 1 });
  h.job({ seq: 2, stage: 'spec' });
  h.job({ seq: 3, ...READY_JOB, stage: 'review', worktree: '/wt/c', branch: 'job/003-job' });
  await h.settle();
  const [first, second, third] = h.engine.state(h.P).jobs;
  assert.equal(first.stage, 'needs-human');
  assert.equal(first.error, 'claude exited with 1');
  assert.equal(first.costUsd, 0.75);
  assert.equal(first.resumeStage, 'intake');
  assert.equal(second.question, 'a plain string');
  assert.equal(second.costUsd, 0);
  assert.equal(third.costUsd, 0);
  assert.equal(
    h.engine.state(h.P).jobs.some((j) => j.active),
    false,
  );
  // Three failed jobs in a row also trip the breaker, which says so once.
  assert.ok(
    h
      .notices()
      .filter((n) => !n.startsWith('paused|'))
      .every((n) => n.startsWith('needs-human|Needs your decision: ')),
  );
  h.cleanup();
});

test('a result that does not fit the stage is an error, not a silent move', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.intake = async () => ({ outcome: { stage: 'spec' }, output: { risk: 'low', surfaces: [], dependsOn: [] }, costUsd: 0 });
  h.job();
  await h.settle();
  assert.equal(h.get('001-job').humanReason, 'error');
  assert.equal(h.get('001-job').question, 'A spec result does not fit a job in intake.');
  h.cleanup();
});

test('a job at a stage that needs its worktree fails clearly when it has none', async () => {
  const h = createRig();
  h.enable();
  h.job({ stage: 'gate', round: 1 });
  await h.settle();
  assert.equal(h.get('001-job').question, 'The job has no worktree yet.');
  h.cleanup();
});

test('a pull request that cannot be made is an error that retries the gate', async () => {
  const h = createRig();
  h.enable();
  h.deps.github.createDraftPr = async () => {
    throw new Error('gh pr create failed: no commits');
  };
  h.job({ stage: 'gate', round: 1, worktree: '/wt/job', branch: 'job/001-job' });
  await h.settle();
  assert.equal(h.get('001-job').humanReason, 'error');
  assert.equal(h.get('001-job').resumeStage, 'gate');
  h.cleanup();
});

test('the pull request of a job without a branch name takes the name from the job id', async () => {
  const h = createRig();
  h.enable();
  h.job({ stage: 'gate', round: 1, worktree: '/wt/job' });
  await h.settle();
  assert.equal(h.names('push')[0][2], 'job/001-job');
  h.cleanup();
});

test('a stage is killed through the function it handed over, and what the killed run reports is dropped', async () => {
  const h = createRig();
  h.enable();
  let killed = 0;
  const gate = h.gate();
  h.deps.stages.impl.intake = async (job, opts) => {
    opts.onKill(() => {
      killed += 1;
    });
    await gate.promise;
    throw new Error('killed');
  };
  h.job();
  await h.engine.tick();
  await tick();
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'stop' }), { ok: true });
  assert.equal(killed, 1);
  gate.release();
  await h.settle();
  assert.equal(h.stage('001-job'), 'stopped', 'the result of the killed run is dropped');
  h.cleanup();
});

test('a spec that failed after the worktree was made runs again in the same worktree', async () => {
  const h = createRig();
  h.enable();
  const dir = path.join(h.deps.worktreesRoot, 'p1', '001-job');
  h.deps.files.write('p1', '001-job', 'setup.json', `${JSON.stringify({ worktree: dir })}\n`);
  h.job({ stage: 'spec', worktree: dir, branch: 'job/001-job' });
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.deepEqual(h.names('addWorktree'), []);
  assert.deepEqual(h.names('setupWorktree'), [], 'its setup ran to the end before');
  h.cleanup();
});

test('a job whose parent is not in the store is not stacked, and a folder with no settings has the defaults', async () => {
  const h = createRig();
  h.enable();
  h.job({ stage: 'spec', parentJobId: 'ghost', folder: '/elsewhere' });
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.equal(h.names('addWorktree')[0][1].startPoint, 'origin/main');
  assert.equal(h.names('createDraftPr')[0][2].base, 'main');
  h.cleanup();
});

test('what a stage reports after a person stopped the job is dropped without an error', async () => {
  const h = createRig();
  h.enable();
  const gate = h.gate();
  const intake = h.deps.stages.impl.intake;
  h.deps.stages.impl.intake = async (job) => {
    await gate.promise;
    return intake(job);
  };
  h.job();
  await h.engine.tick();
  await tick();
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  gate.release();
  await h.settle();
  assert.equal(h.stage('001-job'), 'stopped');
  assert.deepEqual(h.logs(), []);
  assert.equal(h.get('001-job').costUsd, 0);
  h.cleanup();
});
