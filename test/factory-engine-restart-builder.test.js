// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of factory-engine-restart.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig, HEAD } = require('../testing/factory-engine-rig');

const READY_JOB = { stage: 'build', round: 1, roundLimit: 3, worktree: '/wt/job', branch: 'job/001-job' };

/** A promise that ends when `release()` is called, and a way to know that its holder started. */
function latch(rig) {
  const { promise, release } = rig.gate();
  const entered = rig.gate();
  return { promise, release, entered: entered.promise, enter: entered.release };
}

test('a builder that moved HEAD off the job branch sends the build back, and nothing is gated or pushed', async () => {
  const h = createRig();
  h.enable();
  const tips = ['b'.repeat(40), HEAD];
  h.deps.gitOps.resolveRef = async (dir, ref) => {
    h.calls.push(['resolveRef', dir, ref]);
    return ref.startsWith('refs/heads/') ? tips.shift() : 'r1';
  };
  h.job({ ...READY_JOB, stage: 'gate' });
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'pr-ready');
  assert.equal(job.round, 2);
  assert.match(h.deps.files.read(h.P, job.id, 'round-1/checks.md'), /The builder moved HEAD off the job branch/);
  assert.deepEqual(h.names('resolveRef')[0], ['resolveRef', '/wt/job', 'refs/heads/job/001-job']);
  assert.equal(h.names('runGate').length, 1, 'only the second round runs the gate');
  assert.equal(h.names('push').length, 1);
  h.cleanup();
});

test('a builder that answers BLOCKED after pushing to the base branch stops the job, with what the run cost', async () => {
  const h = createRig();
  h.enable();
  const heads = ['r1', 'r2'];
  h.deps.gitOps.remoteRefs = async () => ({ 'refs/heads/main': heads.shift() });
  h.deps.gitOps.isAncestor = async () => true;
  h.deps.stages.impl.build = async (job, input) => ({
    outcome: { stage: 'build', status: 'BLOCKED', blocked: 'No.' },
    output: { status: 'BLOCKED' },
    costUsd: 3,
    sessionId: input.sessionId,
  });
  h.job(READY_JOB);
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.humanReason, 'safety');
  assert.equal(job.costUsd, 3);
  assert.deepEqual(h.logs(), ['factory: 001-job: the remote received a commit of the job branch outside its branch']);
  h.cleanup();
});

test('a builder that fails or is killed after pushing to the base branch also stops the job, and a failure with no push is the error', async () => {
  for (const [name, cost, expected] of [
    ['a failure with a cost', 2, 2],
    ['a failure with none', undefined, 0],
  ]) {
    const h = createRig();
    h.enable();
    const heads = ['r1', 'r2'];
    h.deps.gitOps.remoteRefs = async () => ({ 'refs/heads/main': heads.shift() });
    h.deps.gitOps.isAncestor = async () => true;
    h.deps.stages.impl.build = async () => {
      throw Object.assign(new Error('timed out'), cost === undefined ? {} : { costUsd: cost });
    };
    h.job(READY_JOB);
    await h.settle();
    const job = h.get('001-job');
    assert.equal(job.humanReason, 'safety', name);
    assert.equal(job.costUsd, expected, name);
    h.cleanup();
  }
  const quiet = createRig();
  quiet.enable();
  quiet.deps.stages.impl.build = async () => {
    throw new Error('timed out');
  };
  quiet.job(READY_JOB);
  await quiet.settle();
  assert.equal(quiet.get('001-job').humanReason, 'error');
  assert.equal(quiet.get('001-job').question, 'timed out');
  quiet.cleanup();
});

test('a builder that pushed to the base branch stops the job for a person also when a message reached it meanwhile', async () => {
  for (const [action, expected] of [
    [{ op: 'feedback', text: 'x' }, 'needs-human'],
    [{ op: 'stop' }, 'stopped'],
    [{ op: 'reject', reason: 'no' }, 'rejected'],
  ]) {
    const h = createRig();
    h.enable();
    const heads = ['r1', 'r2'];
    h.deps.gitOps.remoteRefs = async () => ({ 'refs/heads/main': heads.shift() ?? 'r2' });
    h.deps.gitOps.isAncestor = async () => true;
    let builds = 0;
    h.deps.stages.impl.build = async (job) => {
      builds += 1;
      await h.engine.act(h.P, job.id, action);
      throw new Error('killed');
    };
    h.job(READY_JOB);
    await h.settle();
    const job = h.get('001-job');
    assert.deepEqual([job.stage, builds], [expected, 1], action.op);
    if (expected === 'needs-human') assert.equal(job.humanReason, 'safety');
    h.cleanup();
  }
});

test('a build that was stopped is not reported by its end', async () => {
  const h = createRig();
  h.enable();
  const heads = ['r1', 'r2'];
  h.deps.gitOps.remoteRefs = async () => ({ 'refs/heads/main': heads.shift() });
  h.deps.gitOps.isAncestor = async () => true;
  const hold = latch(h);
  h.deps.stages.impl.build = async () => {
    hold.enter();
    await hold.promise;
    throw new Error('killed');
  };
  h.job(READY_JOB);
  await h.engine.tick();
  await hold.entered;
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  hold.release();
  await h.settle();
  assert.equal(h.stage('001-job'), 'stopped');
  assert.equal(h.logs().length, 1, "only the engine's own note about the push");
  h.cleanup();
});

test('the title of a pull request has no emoji and at most 100 characters, and a title that names an assistant is not used', async () => {
  const run = async (specTitle, itemTitle, extra = '') => {
    const h = createRig();
    h.enable();
    h.deps.stages.impl.spec = async (job) => {
      h.deps.files.write(h.P, job.id, 'spec.md', `TITLE: ${specTitle}\n\n## Summary\n\n- one${extra}\n\n## Context\n\nNone.\n`);
      return { outcome: { stage: 'spec' }, output: { touches: [] }, costUsd: 0 };
    };
    h.job({ stage: 'spec', item: h.item('todo:t1', { title: itemTitle }) });
    await h.settle();
    const [, , params] = h.names('createDraftPr')[0];
    h.cleanup();
    return params;
  };
  assert.equal((await run('\u2728 Fix the calendar', 'Item')).title, 'Fix the calendar');
  assert.equal([...(await run('word '.repeat(40), 'Item')).title].length, 100);
  assert.equal((await run('\u{1F680}', '\u{1F916} Plain item')).title, 'Plain item');
  assert.equal((await run('Ask Claude', 'Anthropic things')).title, 'Changes for job 1');
  assert.equal((await run('\u{1F680}', '\u2728')).title, 'Changes for job 1');
});

test('the body of a pull request is sentences of the engine and an excerpt of the summary without paths, at most 300 characters', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.spec = async (job) => {
    h.deps.files.write(h.P, job.id, 'spec.md', `TITLE: T\n\n## Summary\n\n- Edits /Users/me/work/app/src/a.ts\n- ${'long '.repeat(100)}\n\n## Context\n\nNone.\n`);
    return { outcome: { stage: 'spec' }, output: { touches: [] }, costUsd: 0 };
  };
  h.job({ stage: 'spec' });
  await h.settle();
  const { body } = h.names('createDraftPr')[0][2];
  assert.equal(body, 'What changes:\n- Edits [path]', 'an item that does not fit whole is left out');
  assert.ok(!body.includes('/Users'));
  h.cleanup();
});

test('a first item longer than the excerpt is cut at a word; the requirements of the spec, not its summary, say what changes', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.spec = async (job) => {
    h.deps.files.write(h.P, job.id, 'spec.md', `TITLE: T\n\n## Summary\n\n- Intake mentions only add, although multiply is in the file.\n\n## Requirements\n\n1. ${'long '.repeat(100)}\n2. Second\n\n## Context\n\nNone.\n`);
    return { outcome: { stage: 'spec' }, output: { touches: [] }, costUsd: 0 };
  };
  h.job({ stage: 'spec' });
  await h.settle();
  const { body } = h.names('createDraftPr')[0][2];
  assert.match(body, /^What changes:\n- long long .*long\u2026$/);
  assert.ok([...body].length <= 300 + 'What changes:\n'.length);
  assert.ok(!body.includes('Intake'));
  h.cleanup();
});

test('the excerpt in the body of a pull request holds whole requirements, as many as fit, never one cut in the middle', async () => {
  const requirements = [
    'Add multiply(a, b) to the calculator module and export it with the other operations.',
    'Cover multiply with tests for positive numbers, negative numbers and zero, as the other operations are.',
    'Update the README usage section so that multiply is listed next to add and subtract in its examples.',
    'Leave the documentation of the other operations and the continuous integration configuration exactly as they are today.',
  ];
  const h = createRig();
  h.enable();
  h.deps.stages.impl.spec = async (job) => {
    const numbered = requirements.map((requirement, index) => `${index + 1}. ${requirement}`).join('\n');
    h.deps.files.write(h.P, job.id, 'spec.md', `TITLE: T\n\n## Summary\n\n- noted\n\n## Requirements\n\n${numbered}\n\n## Context\n\nNone.\n`);
    return { outcome: { stage: 'spec' }, output: { touches: [] }, costUsd: 0 };
  };
  h.job({ stage: 'spec' });
  await h.settle();
  const { body } = h.names('createDraftPr')[0][2];
  const lines = body.replace(/^What changes:\n/, '').split('\n');
  assert.deepEqual(
    lines,
    requirements.slice(0, 3).map((requirement) => `- ${requirement}`),
  );
  assert.ok(lines.join('\n').length <= 300);
  h.cleanup();
});

test('an issue is asked with a fixed sentence and a short excerpt, without the paths of the computer', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.intake = async () => ({
    outcome: { stage: 'intake', decision: 'NEEDS-INFO', question: 'Is /Users/me/app/src/a.ts the file?' },
    output: { decision: 'NEEDS-INFO', risk: 'low', surfaces: [], dependsOn: [] },
    costUsd: 0,
  });
  h.job({ item: h.item('issue:5') });
  await h.settle();
  assert.equal(h.names('commentIssue')[0][3], 'More information is needed before this can be built:\n\nIs [path] the file?');
  h.cleanup();
});

test('a message to a builder at work stops it, and the same round goes on in the same conversation with the message', async () => {
  const h = createRig();
  h.enable();
  const runs = [];
  let killed = 0;
  let going;
  const started = new Promise((resolve) => {
    going = resolve;
  });
  h.deps.stages.impl.build = async (job, input, opts) => {
    runs.push([job.round, input.sessionId, input.resume, h.deps.files.list(h.P, job.id).filter((name) => name.startsWith('feedback'))]);
    h.deps.files.write(h.P, job.id, 'build.log', 'at work');
    if (runs.length > 1) throw new Error('enough');
    return new Promise((_resolve, reject) => {
      opts.onKill(() => {
        killed += 1;
        reject(new Error('killed'));
      });
      going();
    });
  };
  h.job({ stage: 'build', round: 1, roundLimit: 3, worktree: '/wt', branch: 'job/001-job' });
  await h.engine.tick();
  await started;
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'feedback', text: 'Use the long form.' }), { ok: true });
  assert.equal(killed, 1);
  await h.settle();
  const [first, second] = runs;
  assert.deepEqual([first[0], first[2], first[3]], [1, false, []]);
  assert.deepEqual(second, [1, first[1], true, ['feedback-1.md']], 'the same round and the same conversation, with the message');
  assert.equal(h.get('001-job').error, 'enough', 'the run the message stopped is no failure of the job');
  assert.equal(h.get('001-job').roundLimit, 3);
  h.cleanup();
});
