// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The steps of a factory job after a crash or a stop (src/main/factory/engine-steps.ts, engine-build.ts): the worktree,
// the builder's session and the pull request are saved as soon as they exist and found again, a stop reaches the effects
// outside the machine, and the engine looks at the remote after a build whatever its end.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRig, HEAD } = require('../testing/factory-engine-rig');

const READY_JOB = { stage: 'build', round: 1, roundLimit: 3, worktree: '/wt/job', branch: 'job/001-job' };

/** A promise that ends when `release()` is called, and a way to know that its holder started. */
function latch(rig) {
  const { promise, release } = rig.gate();
  const entered = rig.gate();
  return { promise, release, entered: entered.promise, enter: entered.release };
}

test('a worktree that is there already on the branch of the job is used, and the setup runs in it', async () => {
  const h = createRig();
  h.enable();
  h.deps.gitOps.worktreeBranch = async (dir) => { h.calls.push(['worktreeBranch', dir]); return 'job/001-job'; };
  h.job({ stage: 'spec' });
  await h.settle();
  const job = h.get('001-job');
  const dir = path.join(h.deps.worktreesRoot, 'p1', '001-job');
  assert.equal(job.worktree, dir);
  assert.equal(job.branch, 'job/001-job');
  assert.deepEqual(h.names('worktreeBranch'), [['worktreeBranch', dir]]);
  assert.deepEqual(h.names('addWorktree'), []);
  assert.deepEqual(h.names('attachWorktree'), []);
  assert.equal(h.names('setupWorktree').length, 1, 'the setup still runs: a worktree that was cut short is not known to be ready');
  assert.equal(h.stage('001-job'), 'pr-ready');
  h.cleanup();
});

test('a branch of the job that has no worktree gets one without a new branch', async () => {
  const h = createRig();
  h.enable();
  h.deps.gitOps.resolveRef = async (dir, ref) => (ref.startsWith('refs/remotes/') ? 'r1' : HEAD);
  h.job({ stage: 'spec' });
  await h.settle();
  const dir = path.join(h.deps.worktreesRoot, 'p1', '001-job');
  assert.deepEqual(h.names('attachWorktree'), [['attachWorktree', { repoDir: '/repo', path: dir, branch: 'job/001-job' }]]);
  assert.deepEqual(h.names('addWorktree'), []);
  assert.equal(h.get('001-job').worktree, dir);
  h.cleanup();
});

test('the job names its worktree before the setup command runs, and the setup can be stopped', async () => {
  const h = createRig();
  h.enable();
  const seen = [];
  const hold = latch(h);
  h.deps.setupWorktree = async (job, opts) => {
    seen.push([h.get(job.id).worktree, h.get(job.id).branch, typeof opts.onKill]);
    opts.onKill(() => seen.push('killed'));
    hold.enter();
    await hold.promise;
    return { error: 'The setup command was stopped.' };
  };
  h.job({ stage: 'spec' });
  await h.engine.tick();
  await hold.entered;
  assert.deepEqual(seen, [[path.join(h.deps.worktreesRoot, 'p1', '001-job'), 'job/001-job', 'function']]);
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  assert.equal(seen.at(-1), 'killed');
  hold.release();
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'stopped');
  assert.equal(job.worktree, path.join(h.deps.worktreesRoot, 'p1', '001-job'), 'a stopped job keeps its worktree');
  assert.deepEqual(h.names('removeWorktree'), []);
  assert.deepEqual(h.logs(), []);
  h.cleanup();
});

test('a setup a stop interrupted runs again on retry, and a setup that ended leaves a marker so it never runs twice', async () => {
  const h = createRig();
  h.enable();
  const hold = latch(h);
  const dir = path.join(h.deps.worktreesRoot, 'p1', '001-job');
  const marker = () => h.deps.files.read('p1', '001-job', 'setup.json');
  let runs = 0;
  h.deps.setupWorktree = async (job, opts) => {
    runs += 1;
    if (runs > 1) return { ok: true };
    opts.onKill(() => undefined);
    hold.enter();
    await hold.promise;
    return { error: 'The setup command was stopped.' };
  };
  h.job({ stage: 'spec' });
  await h.engine.tick();
  await hold.entered;
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  hold.release();
  await h.settle();
  assert.equal(h.stage('001-job'), 'stopped');
  assert.equal(marker(), null, 'a setup that did not end leaves no marker');
  await h.engine.act(h.P, '001-job', { op: 'retry' });
  await h.settle();
  assert.equal(runs, 2, 'the retry runs the setup again');
  assert.equal(marker(), `${JSON.stringify({ worktree: dir })}\n`);
  assert.equal(h.stage('001-job'), 'pr-ready');
  h.cleanup();
});

test('a spec step with a marker of another worktree runs the setup again', async () => {
  const h = createRig();
  h.enable();
  h.deps.files.write('p1', '001-job', 'setup.json', `${JSON.stringify({ worktree: '/elsewhere' })}\n`);
  h.job({ stage: 'spec' });
  await h.settle();
  assert.equal(h.names('setupWorktree').length, 1);
  h.cleanup();
});

test('a stage that hands over its kill function after a person stopped the run is killed at once', async () => {
  const h = createRig();
  h.enable();
  const hold = latch(h);
  const killed = [];
  h.deps.stages.impl.intake = async (job, opts) => {
    hold.enter();
    await hold.promise;
    opts.onKill(() => killed.push('late'));
    return { outcome: { stage: 'intake', decision: 'ACCEPT' }, output: { decision: 'ACCEPT', risk: 'low', surfaces: [], dependsOn: [] }, costUsd: 0 };
  };
  h.job({ stage: 'intake' });
  await h.engine.tick();
  await hold.entered;
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  assert.deepEqual(killed, [], 'nothing was registered to kill yet');
  hold.release();
  await h.settle();
  assert.deepEqual(killed, ['late'], 'the process that spawned after the stop is killed as it appears');
  assert.equal(h.stage('001-job'), 'stopped');
  h.cleanup();
});

test('a setup that fails removes the worktree and the job no longer names it, so a retry makes it again', async () => {
  const h = createRig();
  h.enable();
  const answers = [{ error: 'The setup command failed (exit code 1): npm ERR!' }, { ok: true }];
  h.deps.setupWorktree = async () => answers.shift();
  h.job({ stage: 'spec' });
  await h.settle();
  const failed = h.get('001-job');
  assert.equal(failed.stage, 'needs-human');
  assert.equal(failed.humanReason, 'error');
  assert.match(failed.question, /npm ERR!/);
  assert.equal(failed.worktree, undefined);
  assert.equal(failed.branch, undefined);
  assert.equal(h.names('removeWorktree').length, 1);
  assert.ok(h.events('001-job').includes('worktree-removed'));
  await h.engine.act(h.P, '001-job', { op: 'retry' });
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.equal(h.names('addWorktree').length, 2);
  h.cleanup();
});

test('the session id of the builder is saved before the builder starts, and a restart uses it without resuming a session that never ran', async () => {
  const h = createRig();
  h.enable();
  const inputs = [];
  h.deps.stages.impl.build = async (job, input) => {
    inputs.push({ ...input, saved: h.get(job.id).builderSessionId });
    throw new Error('the app quit');
  };
  h.job(READY_JOB);
  await h.settle();
  const agent = { provider: 'claude', model: 'sonnet' };
  assert.deepEqual(inputs, [{ sessionId: 'session-1', resume: false, agent, saved: 'session-1' }]);
  assert.equal(h.get('001-job').builderSessionId, 'session-1');
  assert.equal(h.get('001-job').stage, 'needs-human');
  await h.engine.act(h.P, '001-job', { op: 'retry' });
  await h.settle();
  assert.deepEqual(inputs.map(i => [i.sessionId, i.resume]), [['session-1', false], ['session-1', false]], 'no new session, and no resume without a log');
  h.deps.files.write(h.P, '001-job', 'build.log', '{"type":"system"}\n');
  await h.engine.act(h.P, '001-job', { op: 'retry' });
  await h.settle();
  assert.deepEqual(inputs.at(-1), { sessionId: 'session-1', resume: true, agent, saved: 'session-1' }, 'the log says the session started');
  assert.equal(h.names('stage:build').length, 3);
  h.cleanup();
});

test('the pull request of the branch is found again, not made twice, and the job holds it before the next stage', async () => {
  const h = createRig();
  h.enable();
  h.deps.github.findOpenPr = async (repo, head) => { h.calls.push(['findOpenPr', repo, head]); return { number: 9, url: 'https://example.test/pull/9' }; };
  h.job(READY_JOB);
  await h.settle();
  assert.deepEqual(h.get('001-job').pr, { number: 9, url: 'https://example.test/pull/9' });
  assert.deepEqual(h.names('findOpenPr'), [['findOpenPr', 'o/r', 'job/001-job']]);
  assert.deepEqual(h.names('createDraftPr'), []);
  const events = h.events('001-job');
  assert.ok(events.indexOf('pr') < events.indexOf('gate'), events.join());
  h.cleanup();
});

test('a new pull request is saved on the job as soon as it is made, and a job that has one only pushes', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.review = async (job) => {
    h.calls.push(['seen-pr', h.get(job.id).pr]);
    return { outcome: { stage: 'review', changes: [] }, outputs: {}, costUsd: 0 };
  };
  h.job(READY_JOB);
  await h.settle();
  assert.equal(h.names('createDraftPr').length, 1);
  assert.deepEqual(h.names('seen-pr'), [['seen-pr', { number: 7, url: 'https://example.test/pull/7' }]]);
  await h.engine.act(h.P, '001-job', { op: 'feedback', text: 'more' });
  await h.settle();
  assert.equal(h.names('createDraftPr').length, 1, 'the second round does not make another');
  assert.equal(h.names('findOpenPr').length, 1);
  assert.equal(h.names('push').length, 2);
  h.cleanup();
});

test('a stop while the gate runs kills it, and nothing goes to the remote when it ends', async () => {
  const h = createRig();
  h.enable();
  const hold = latch(h);
  h.deps.runGate = async (job, purpose, opts) => {
    h.calls.push(['runGate', job.id, purpose, typeof opts.onKill]);
    opts.onKill(() => h.calls.push(['killed']));
    hold.enter();
    await hold.promise;
    return { report: { pass: true, exitCode: 0, seconds: 1, commit: HEAD, protected: [], scriptsChanged: false, logTail: '' }, log: 'ok\n' };
  };
  h.job({ ...READY_JOB, stage: 'gate' });
  await h.engine.tick();
  await hold.entered;
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  assert.deepEqual(h.names('killed'), [['killed']]);
  hold.release();
  await h.settle();
  assert.deepEqual(h.names('runGate'), [['runGate', '001-job', 'round', 'function']]);
  assert.deepEqual(h.names('push'), []);
  assert.deepEqual(h.names('findOpenPr'), []);
  assert.deepEqual(h.names('createDraftPr'), []);
  assert.equal(h.get('001-job').pr, undefined);
  assert.equal(h.stage('001-job'), 'stopped');
  h.cleanup();
});

test('a stop while the branch is pushed leaves no pull request behind', async () => {
  const h = createRig();
  h.enable();
  const hold = latch(h);
  h.deps.gitOps.push = async (...args) => { h.calls.push(['push', ...args]); hold.enter(); await hold.promise; };
  h.job({ ...READY_JOB, stage: 'gate' });
  await h.engine.tick();
  await hold.entered;
  await h.engine.act(h.P, '001-job', { op: 'reject', reason: 'no' });
  hold.release();
  await h.settle();
  assert.deepEqual(h.names('findOpenPr'), []);
  assert.deepEqual(h.names('createDraftPr'), []);
  assert.equal(h.stage('001-job'), 'rejected');
  h.cleanup();
});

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
    outcome: { stage: 'build', status: 'BLOCKED', blocked: 'No.' }, output: { status: 'BLOCKED' }, costUsd: 3, sessionId: input.sessionId,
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
  for (const [name, cost, expected] of [['a failure with a cost', 2, 2], ['a failure with none', undefined, 0]]) {
    const h = createRig();
    h.enable();
    const heads = ['r1', 'r2'];
    h.deps.gitOps.remoteRefs = async () => ({ 'refs/heads/main': heads.shift() });
    h.deps.gitOps.isAncestor = async () => true;
    h.deps.stages.impl.build = async () => { throw Object.assign(new Error('timed out'), cost === undefined ? {} : { costUsd: cost }); };
    h.job(READY_JOB);
    await h.settle();
    const job = h.get('001-job');
    assert.equal(job.humanReason, 'safety', name);
    assert.equal(job.costUsd, expected, name);
    h.cleanup();
  }
  const quiet = createRig();
  quiet.enable();
  quiet.deps.stages.impl.build = async () => { throw new Error('timed out'); };
  quiet.job(READY_JOB);
  await quiet.settle();
  assert.equal(quiet.get('001-job').humanReason, 'error');
  assert.equal(quiet.get('001-job').question, 'timed out');
  quiet.cleanup();
});

test('a builder that pushed to the base branch stops the job for a person also when a message reached it meanwhile', async () => {
  for (const [action, expected] of [[{ op: 'feedback', text: 'x' }, 'needs-human'], [{ op: 'stop' }, 'stopped'], [{ op: 'reject', reason: 'no' }, 'rejected']]) {
    const h = createRig();
    h.enable();
    const heads = ['r1', 'r2'];
    h.deps.gitOps.remoteRefs = async () => ({ 'refs/heads/main': heads.shift() ?? 'r2' });
    h.deps.gitOps.isAncestor = async () => true;
    let builds = 0;
    h.deps.stages.impl.build = async (job) => { builds += 1; await h.engine.act(h.P, job.id, action); throw new Error('killed'); };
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
  h.deps.stages.impl.build = async () => { hold.enter(); await hold.promise; throw new Error('killed'); };
  h.job(READY_JOB);
  await h.engine.tick();
  await hold.entered;
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  hold.release();
  await h.settle();
  assert.equal(h.stage('001-job'), 'stopped');
  assert.equal(h.logs().length, 1, 'only the engine\'s own note about the push');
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
  assert.deepEqual(lines, requirements.slice(0, 3).map((requirement) => `- ${requirement}`));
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
  const started = new Promise((resolve) => { going = resolve; });
  h.deps.stages.impl.build = async (job, input, opts) => {
    runs.push([job.round, input.sessionId, input.resume, h.deps.files.list(h.P, job.id).filter((name) => name.startsWith('feedback'))]);
    h.deps.files.write(h.P, job.id, 'build.log', 'at work');
    if (runs.length > 1) throw new Error('enough');
    return new Promise((_resolve, reject) => { opts.onKill(() => { killed += 1; reject(new Error('killed')); }); going(); });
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
