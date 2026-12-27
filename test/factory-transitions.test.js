// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require(srcPaths.file('src/common/factory/transitions.ts'));

const CTX = { maxRounds: 3 };
const job = (extra = {}) => ({ stage: 'build', round: 1, roundLimit: 3, level: 'pr', ...extra });
const after = (stage, outcome, extra) => T.afterOutcome(job({ stage, ...extra }), { stage, ...outcome }, CTX);
const human = (stage, action, extra) => T.afterHuman(job({ stage, ...extra }), action, CTX);

test('the stage sets split the fourteen stages', () => {
  assert.deepEqual([...T.RUNNING_STAGES], ['intake', 'spec', 'build', 'gate', 'review', 'approve', 'merging']);
  assert.deepEqual([...T.WAITING_STAGES], ['queued', 'needs-info', 'needs-human', 'pr-ready']);
  assert.deepEqual([...T.FINAL_STAGES], ['merged', 'rejected', 'stopped']);
});

test('canMove allows the normal flow and nothing else from a stage', () => {
  const ok = [
    ['queued', 'intake'],
    ['queued', 'spec'],
    ['queued', 'build'],
    ['intake', 'spec'],
    ['intake', 'needs-info'],
    ['needs-info', 'intake'],
    ['spec', 'build'],
    ['build', 'gate'],
    ['gate', 'review'],
    ['gate', 'build'],
    ['review', 'approve'],
    ['review', 'build'],
    ['approve', 'merging'],
    ['approve', 'pr-ready'],
    ['approve', 'needs-human'],
    ['pr-ready', 'build'],
    ['pr-ready', 'merging'],
    ['needs-human', 'build'],
    ['needs-human', 'gate'],
    ['merging', 'needs-human'],
  ];
  for (const [from, to] of ok) assert.equal(T.canMove(from, to), true, `${from} -> ${to}`);
  const no = [
    ['queued', 'gate'],
    ['intake', 'build'],
    ['spec', 'gate'],
    ['build', 'review'],
    ['gate', 'approve'],
    ['needs-info', 'build'],
    ['merged', 'build'],
    ['rejected', 'intake'],
  ];
  for (const [from, to] of no) assert.equal(T.canMove(from, to), false, `${from} -> ${to}`);
});

test('canMove: an open job can be merged or stopped from any stage, a closed one cannot', () => {
  for (const from of [...T.RUNNING_STAGES, ...T.WAITING_STAGES]) {
    assert.equal(T.canMove(from, 'merged'), true, from);
    assert.equal(T.canMove(from, 'stopped'), true, from);
  }
  for (const from of ['merged', 'rejected', 'stopped']) {
    assert.equal(T.canMove(from, 'merged'), false, from);
    assert.equal(T.canMove(from, 'stopped'), false, from);
  }
});

test('canMove: rejection comes from the intake or from a waiting stage', () => {
  for (const from of ['intake', 'queued', 'needs-info', 'needs-human', 'pr-ready']) {
    assert.equal(T.canMove(from, 'rejected'), true, from);
  }
  for (const from of ['spec', 'build', 'gate', 'review', 'approve', 'merging', 'merged', 'rejected', 'stopped']) {
    assert.equal(T.canMove(from, 'rejected'), false, from);
  }
});

test('canMove: a stopped job can resume in any open stage and nowhere else', () => {
  for (const to of [...T.RUNNING_STAGES, ...T.WAITING_STAGES]) assert.equal(T.canMove('stopped', to), true, to);
  for (const to of ['merged', 'rejected', 'stopped']) assert.equal(T.canMove('stopped', to), false, to);
});

test('intake: accept goes to spec, reject ends, needs-info asks', () => {
  assert.deepEqual(after('intake', { decision: 'ACCEPT' }), { stage: 'spec', round: 1, roundLimit: 3 });
  assert.deepEqual(after('intake', { decision: 'REJECT' }), { stage: 'rejected', round: 1, roundLimit: 3 });
  assert.deepEqual(after('intake', { decision: 'NEEDS-INFO', question: 'Which file?' }), {
    stage: 'needs-info',
    round: 1,
    roundLimit: 3,
    question: 'Which file?',
  });
  assert.equal(after('intake', { decision: 'NEEDS-INFO' }).question, 'More information is needed to start.');
});

test('spec: the build starts at round 1 with the whole budget, or the user reviews the spec first', () => {
  assert.deepEqual(after('spec', {}, { round: 0, roundLimit: 0 }), { stage: 'build', round: 1, roundLimit: 3 });
  assert.deepEqual(after('spec', {}, { level: 'spec' }), {
    stage: 'needs-human',
    round: 1,
    roundLimit: 3,
    humanReason: 'spec-review',
    question: 'Review the spec, then approve it to start the build.',
  });
});

test('build: ready goes to the gate, blocked asks with the blocked text', () => {
  assert.deepEqual(after('build', { status: 'READY' }), { stage: 'gate', round: 1, roundLimit: 3 });
  assert.deepEqual(after('build', { status: 'BLOCKED', blocked: 'No API key' }), {
    stage: 'needs-human',
    round: 1,
    roundLimit: 3,
    humanReason: 'blocked',
    question: 'No API key',
  });
  assert.equal(after('build', { status: 'BLOCKED' }).question, 'The build is blocked.');
});

test('gate: a pass goes to review, a failure builds again while rounds last', () => {
  assert.equal(after('gate', { pass: true }).stage, 'review');
  assert.deepEqual(after('gate', { pass: false }, { round: 2 }), { stage: 'build', round: 3, roundLimit: 3 });
  assert.deepEqual(after('gate', { pass: false }, { round: 3 }), {
    stage: 'needs-human',
    round: 3,
    roundLimit: 3,
    humanReason: 'gate',
    question: 'The checks still fail after the last round.',
  });
});

test('review: no changes goes to approve, changes build again while rounds last', () => {
  assert.equal(after('review', { changes: [] }).stage, 'approve');
  assert.deepEqual(after('review', { changes: ['code'] }, { round: 1 }), { stage: 'build', round: 2, roundLimit: 3 });
  assert.deepEqual(after('review', { changes: ['code', 'ux'] }, { round: 3 }), {
    stage: 'needs-human',
    round: 3,
    roundLimit: 3,
    humanReason: 'rounds',
    question: 'The reviewers still ask for changes after the last round.',
  });
});

test('approve: escalate asks, approve goes to the pull request or, at level merge, to the merge', () => {
  assert.deepEqual(after('approve', { decision: 'ESCALATE', question: 'Touches billing' }), {
    stage: 'needs-human',
    round: 1,
    roundLimit: 3,
    humanReason: 'escalation',
    question: 'Touches billing',
  });
  assert.equal(after('approve', { decision: 'ESCALATE' }).question, 'The change needs a person to look at it.');
  assert.equal(after('approve', { decision: 'APPROVE' }).stage, 'pr-ready');
  assert.equal(after('approve', { decision: 'APPROVE' }, { level: 'merge' }).stage, 'merging');
});

test('approve: at level merge a no goes back to the builder, and to a person only when no round is left', () => {
  assert.deepEqual(after('approve', { decision: 'ESCALATE', question: 'Touches billing' }, { level: 'merge' }), { stage: 'build', round: 2, roundLimit: 3 });
  const last = { level: 'merge', round: 3 };
  assert.deepEqual(after('approve', { decision: 'ESCALATE', question: 'Touches billing' }, last), {
    stage: 'needs-human',
    round: 3,
    roundLimit: 3,
    humanReason: 'rounds',
    question: 'The approver did not let the change through after the last round: Touches billing',
  });
  assert.match(after('approve', { decision: 'ESCALATE' }, last).question, /last round: it gave no reason\.$/);
});

test('merging: ok is merged, a failure asks with the error', () => {
  assert.deepEqual(after('merging', { ok: true }), { stage: 'merged', round: 1, roundLimit: 3 });
  assert.deepEqual(after('merging', { ok: false, error: 'Conflict' }), {
    stage: 'needs-human',
    round: 1,
    roundLimit: 3,
    humanReason: 'merge',
    question: 'Conflict',
  });
  assert.equal(after('merging', { ok: false }).question, 'The merge failed.');
});

test('an outcome of another stage than the job is in is refused', () => {
  const result = T.afterOutcome(job({ stage: 'gate' }), { stage: 'build', status: 'READY' }, CTX);
  assert.deepEqual(result, { refused: 'A build result does not fit a job in gate.' });
});

test('afterOutcome never changes the job', () => {
  const j = job({ stage: 'gate', round: 3 });
  const copy = structuredClone(j);
  T.afterOutcome(j, { stage: 'gate', pass: false }, CTX);
  assert.deepEqual(j, copy);
});

test('answer: only a job in needs-info goes back to intake', () => {
  assert.deepEqual(human('needs-info', { op: 'answer', text: 'x' }), { stage: 'intake', round: 1, roundLimit: 3 });
  assert.match(human('build', { op: 'answer', text: 'x' }).refused, /no question to answer in build/);
});

test('feedback: needs-human and pr-ready build again with a new budget of rounds', () => {
  const expected = { stage: 'build', round: 4, roundLimit: 6 };
  assert.deepEqual(human('needs-human', { op: 'feedback', text: 'x' }, { round: 3 }), expected);
  assert.deepEqual(human('pr-ready', { op: 'feedback', text: 'x' }, { round: 3 }), expected);
  assert.match(human('review', { op: 'feedback', text: 'x' }).refused, /Feedback does not fit a job in review/);
});

test('feedback to a builder at work goes on with the same round, which costs none of the budget', () => {
  assert.deepEqual(human('build', { op: 'feedback', text: 'x' }, { round: 2, roundLimit: 3 }), { stage: 'build', round: 2, roundLimit: 3 });
});

test('retry of a job held by its base branch starts the build, or the stage it was to go on with', () => {
  assert.equal(human('queued', { op: 'retry' }, { waitsFor: 'base' }).stage, 'build');
  assert.equal(human('queued', { op: 'retry' }, { waitsFor: 'base', resumeStage: 'spec' }).stage, 'spec');
});

test('approve-spec: only a spec waiting for review starts the build', () => {
  const waiting = { humanReason: 'spec-review', round: 1 };
  assert.deepEqual(human('needs-human', { op: 'approve-spec' }, waiting), { stage: 'build', round: 1, roundLimit: 3 });
  assert.match(human('needs-human', { op: 'approve-spec' }, { humanReason: 'gate' }).refused, /no spec waiting/);
  assert.match(human('pr-ready', { op: 'approve-spec' }).refused, /no spec waiting/);
});

test('retry: an error or a stop runs the stage again, anything else is refused', () => {
  const error = { humanReason: 'error', resumeStage: 'gate' };
  assert.deepEqual(human('needs-human', { op: 'retry' }, error), { stage: 'gate', round: 1, roundLimit: 3 });
  assert.deepEqual(human('stopped', { op: 'retry' }, { resumeStage: 'review' }), {
    stage: 'review',
    round: 1,
    roundLimit: 3,
  });
  assert.match(human('needs-human', { op: 'retry' }, { humanReason: 'gate' }).refused, /Nothing to retry in needs-human/);
  assert.match(human('pr-ready', { op: 'retry' }).refused, /Nothing to retry in pr-ready/);
  assert.match(human('stopped', { op: 'retry' }).refused, /does not say which stage/);
});

test('reject: any open job is rejected, and so is a stopped one (its worktree goes only this way); a closed one is refused', () => {
  for (const stage of [...T.RUNNING_STAGES, ...T.WAITING_STAGES, 'stopped']) {
    assert.deepEqual(human(stage, { op: 'reject', reason: 'no' }), { stage: 'rejected', round: 1, roundLimit: 3 }, stage);
  }
  for (const stage of ['merged', 'rejected']) {
    assert.deepEqual(human(stage, { op: 'reject', reason: 'no' }), { refused: `The job is already ${stage}.` });
  }
});

test('stop: any open job stops and remembers its stage, a closed one is refused', () => {
  for (const stage of [...T.RUNNING_STAGES, ...T.WAITING_STAGES]) {
    assert.deepEqual(human(stage, { op: 'stop' }, { round: 2 }), {
      stage: 'stopped',
      round: 2,
      roundLimit: 3,
      resumeStage: stage,
    });
  }
  assert.deepEqual(human('merged', { op: 'stop' }), { refused: 'The job is already merged.' });
  assert.deepEqual(human('stopped', { op: 'stop' }), { refused: 'The job is already stopped.' });
});

test('afterHuman never changes the job', () => {
  const j = job({ stage: 'pr-ready', round: 2 });
  const copy = structuredClone(j);
  T.afterHuman(j, { op: 'feedback', text: 'x' }, CTX);
  assert.deepEqual(j, copy);
});

test('canMove: every running stage can hand a job to a person', () => {
  for (const from of T.RUNNING_STAGES) assert.equal(T.canMove(from, 'needs-human'), true, from);
});

test('afterError: a stage that failed to run waits for a person, who can retry it', () => {
  assert.deepEqual(T.afterError(job({ stage: 'spec', round: 2, roundLimit: 4 }), 'git failed'), {
    stage: 'needs-human',
    round: 2,
    roundLimit: 4,
    humanReason: 'error',
    question: 'git failed',
    resumeStage: 'spec',
  });
  const failed = T.afterError(job({ stage: 'gate' }), 'no space');
  assert.deepEqual(human('needs-human', { op: 'retry' }, { humanReason: 'error', resumeStage: failed.resumeStage }), {
    stage: 'gate',
    round: 1,
    roundLimit: 3,
  });
});

test('stop keeps what a person was asked, and a retry of the stopped job asks it again', () => {
  const waiting = { humanReason: 'gate', question: 'Keep going?', round: 2 };
  const stopped = human('needs-human', { op: 'stop' }, waiting);
  assert.deepEqual(stopped, {
    stage: 'stopped',
    round: 2,
    roundLimit: 3,
    resumeStage: 'needs-human',
    humanReason: 'gate',
    question: 'Keep going?',
  });
  assert.deepEqual(human('stopped', { op: 'retry' }, { ...waiting, ...stopped }), {
    stage: 'needs-human',
    round: 2,
    roundLimit: 3,
    humanReason: 'gate',
    question: 'Keep going?',
  });
  const info = human('needs-info', { op: 'stop' }, { question: 'Which page?' });
  assert.equal(info.question, 'Which page?');
  assert.deepEqual(human('stopped', { op: 'retry' }, info), { stage: 'needs-info', round: 1, roundLimit: 3, question: 'Which page?' });
});

test('stop of a failed job comes back to the stage that failed, a stopped queued or running job runs again', () => {
  const failed = { humanReason: 'error', question: 'git failed', resumeStage: 'gate' };
  const stopped = human('needs-human', { op: 'stop' }, failed);
  assert.equal(stopped.resumeStage, 'gate');
  assert.deepEqual(human('stopped', { op: 'retry' }, stopped), { stage: 'gate', round: 1, roundLimit: 3 });
  const waitsForSpec = human('needs-human', { op: 'stop' }, { humanReason: 'error', resumeStage: undefined, question: 'x' });
  assert.equal(waitsForSpec.resumeStage, 'needs-human');
  assert.deepEqual(human('stopped', { op: 'retry' }, { resumeStage: 'build' }), { stage: 'build', round: 1, roundLimit: 3 });
});

test('feedback at the review of the spec writes the spec again, with the round it was at', () => {
  const waiting = { humanReason: 'spec-review', round: 0, question: 'Review the spec.' };
  assert.deepEqual(human('needs-human', { op: 'feedback', text: 'x' }, waiting), { stage: 'spec', round: 0, roundLimit: 3 });
  // Any other reason is feedback on the build.
  assert.deepEqual(human('needs-human', { op: 'feedback', text: 'x' }, { humanReason: 'gate', round: 2 }), { stage: 'build', round: 3, roundLimit: 5 });
});

test('stopping a job that waits in the queue keeps the stage it was held for, and a retry runs that stage', () => {
  const stopped = human('queued', { op: 'stop' }, { round: 1, resumeStage: 'build' });
  assert.deepEqual(stopped, { stage: 'stopped', round: 1, roundLimit: 3, resumeStage: 'build' });
  assert.deepEqual(human('stopped', { op: 'retry' }, stopped), { stage: 'build', round: 1, roundLimit: 3 });
  // A new job in the queue holds no stage: it comes back to the queue.
  assert.equal(human('queued', { op: 'stop' }, { round: 0 }).resumeStage, 'queued');
});
