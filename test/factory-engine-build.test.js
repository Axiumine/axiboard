// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The build, the gate, the review and the approval of a factory job (src/main/factory/engine-build.ts and
// engine-steps.ts): what the engine looks at after the builder, what it publishes, and who decides next.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig, HEAD } = require('../testing/factory-engine-rig');

const READY_JOB = { stage: 'build', round: 1, roundLimit: 3, worktree: '/wt/job', branch: 'job/001-job' };
const CONVENTIONAL = { '/repo': { checkCommand: 'npm test', setupCommand: '', baseBranch: 'main', protectedPaths: [], commitStyle: 'conventional' } };

test('the build resumes the builder session in the next round', async () => {
  const h = createRig();
  h.enable();
  const inputs = [];
  let reviews = 0;
  h.deps.stages.impl.build = async (job, input) => {
    inputs.push(input);
    return { outcome: { stage: 'build', status: 'READY' }, output: { status: 'READY' }, costUsd: 1, sessionId: input.sessionId };
  };
  h.deps.stages.impl.review = async () => {
    reviews += 1;
    const changes = reviews === 1 ? ['code'] : [];
    return { outcome: { stage: 'review', changes }, outputs: { code: { verdict: changes.length > 0 ? 'CHANGES' : 'PASS' } }, costUsd: 0 };
  };
  h.job({ stage: 'build', round: 1, worktree: '/wt/job', branch: 'job/001-job' });
  await h.settle();
  const agent = { provider: 'claude', model: 'sonnet' };
  assert.deepEqual(inputs, [
    { sessionId: 'session-1', resume: false, agent },
    { sessionId: 'session-1', resume: true, agent },
  ]);
  assert.equal(h.get('001-job').round, 2);
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.equal(h.names('createDraftPr').length, 1, 'the pull request is made once');
  assert.equal(h.names('push').length, 2, 'every passing gate pushes');
  h.cleanup();
});

test('a build the builder cannot do waits for a person', async () => {
  const h = createRig();
  h.enable({ rules: { checkBase: false } });
  h.deps.stages.impl.build = async (job, input) => ({
    outcome: { stage: 'build', status: 'BLOCKED', blocked: 'The API is missing.' },
    output: { status: 'BLOCKED' },
    costUsd: 3,
    sessionId: input.sessionId,
  });
  h.job(READY_JOB);
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'needs-human');
  assert.equal(job.humanReason, 'blocked');
  assert.equal(job.question, 'The API is missing.');
  assert.equal(job.builderSessionId, 'session-1');
  assert.equal(h.names('commitMessages').length, 0, 'a blocked build is not looked at');
  h.cleanup();
});

/** A remote whose base branch is at each of `heads` in turn (null: gone), and `extra` besides. */
function remoteAt(heads, extra = {}) {
  return async () => {
    const head = heads.shift();
    return { ...(head === null ? {} : { 'refs/heads/main': head }), ...extra };
  };
}

test('a builder that moved the base branch on the remote to a commit of the job branch stops the job', async () => {
  const h = createRig();
  h.enable();
  h.deps.gitOps.remoteRefs = remoteAt(['r1', 'r2']);
  h.deps.gitOps.isAncestor = async (dir, a, b) => {
    h.calls.push(['isAncestor', dir, a, b]);
    return true;
  };
  h.job(READY_JOB);
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'needs-human');
  assert.equal(job.humanReason, 'safety');
  assert.match(job.question, /A branch or a tag on the remote changed/);
  assert.deepEqual(h.names('isAncestor'), [['isAncestor', '/wt/job', 'r2', 'HEAD']]);
  assert.deepEqual(h.names('fetch'), [['fetch', '/repo', ['refs/heads/main']]]);
  h.cleanup();
});

test('a base branch that moved for other reasons, or did not move, is no safety problem', async () => {
  for (const [heads, looked] of [
    [['r1', 'r2'], 1],
    [['r1', 'r1'], 0],
    [['r1', null], 0],
  ]) {
    const h = createRig();
    h.enable();
    h.deps.gitOps.remoteRefs = remoteAt(heads);
    h.job(READY_JOB);
    await h.settle();
    assert.equal(h.stage('001-job'), 'pr-ready');
    assert.equal(h.names('isAncestor').length, looked);
    h.cleanup();
  }
});

test('commit messages that break the rules, or a dirty tree, send the build back like a failed gate', async () => {
  const h = createRig();
  h.enable({ folders: CONVENTIONAL, rules: { checkBase: false } });
  const messages = [['wip stuff', 'feat(x): fine'], ['feat(x): fine']];
  const clean = [false, true];
  h.deps.gitOps.commitMessages = async () => messages.shift();
  h.deps.gitOps.isClean = async () => clean.shift();
  h.job(READY_JOB);
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'pr-ready');
  assert.equal(job.round, 2);
  const checks = h.deps.files.read(h.P, job.id, 'round-1/checks.md');
  assert.match(checks, /^GATE: FAIL/);
  assert.match(checks, /The working tree has changes that are not committed\./);
  assert.match(checks, /wip stuff: The subject is not <type>/);
  assert.match(h.deps.files.read(h.P, job.id, 'round-1/checks.log'), /wip stuff/);
  assert.equal(h.names('runGate').length, 1, 'the gate did not run for the first round');
  assert.equal(h.names('stage:build').length, 2);
  h.cleanup();
});

test('a build that keeps breaking the commit rules ends with the person when the rounds are used up', async () => {
  const h = createRig();
  h.enable({ maxRounds: 1, folders: CONVENTIONAL });
  h.deps.gitOps.commitMessages = async () => ['Co-' + 'Authored-By: someone'];
  h.job({ ...READY_JOB, roundLimit: 1 });
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'needs-human');
  assert.equal(job.humanReason, 'gate');
  assert.equal(job.gate, 'FAIL');
  h.cleanup();
});

test('a failed gate sends the build back with the output in the round folder, and publishes nothing', async () => {
  const h = createRig();
  h.enable();
  let runs = 0;
  h.state.gate = () => {
    runs += 1;
    return {
      report: { pass: runs > 1, exitCode: runs > 1 ? 0 : 1, seconds: 2, commit: HEAD, protected: ['.github/ci.yml'], scriptsChanged: false, logTail: 'tail' },
      log: `run ${runs}\n`,
    };
  };
  h.job(READY_JOB);
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.round, 2);
  assert.equal(job.gate, 'PASS');
  assert.match(h.deps.files.read(h.P, job.id, 'round-1/checks.md'), /^GATE: FAIL/);
  assert.equal(h.deps.files.read(h.P, job.id, 'round-1/checks.log'), 'run 1\n');
  assert.equal(h.deps.files.read(h.P, job.id, 'round-2/checks.log'), 'run 2\n');
  assert.equal(h.names('push').length, 1, 'only the passing gate pushes');
  h.cleanup();
});

test('a pull request title that names an assistant falls back to the item title; the rest of the text is kept', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.spec = async (job) => {
    h.deps.files.write(h.P, job.id, 'spec.md', 'STATUS: READY\nTITLE: Ask Claude\n\n## Summary\n\n- one\n\n## Context\n\nNone.\n');
    return { outcome: { stage: 'spec' }, output: {}, costUsd: 0 };
  };
  h.job({ stage: 'spec', item: h.item('issue:12', { title: 'Plain title' }) });
  await h.settle();
  assert.deepEqual(h.names('createDraftPr')[0][2], { base: 'main', head: 'job/001-job', title: 'Plain title', body: 'What changes:\n- one\n\nCloses #12' });
  h.cleanup();
});

test('a pull request without a spec file takes the item title and an empty body', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.spec = async () => ({ outcome: { stage: 'spec' }, output: {}, costUsd: 0 });
  h.job({ stage: 'spec' });
  await h.settle();
  assert.deepEqual(h.names('createDraftPr')[0][2], { base: 'main', head: 'job/001-job', title: 'Item t1', body: '' });
  h.cleanup();

  const noSummary = createRig();
  noSummary.enable();
  noSummary.deps.stages.impl.spec = async (job) => {
    noSummary.deps.files.write(noSummary.P, job.id, 'spec.md', 'TITLE: A title\n\n## Context\n\nNone.\n');
    return { outcome: { stage: 'spec' }, output: {}, costUsd: 0 };
  };
  noSummary.job({ stage: 'spec' });
  await noSummary.settle();
  assert.equal(noSummary.names('createDraftPr')[0][2].title, 'A title');
  assert.equal(noSummary.names('createDraftPr')[0][2].body, '');
  noSummary.cleanup();
});

test("the reviewers of the screens get the screenshots of the folder's command, and a review without them never waits for it", async () => {
  const review = async (reviewers, shots) => {
    const h = createRig();
    h.enable();
    const seen = [];
    h.deps.takeShots = async (job) => {
      h.calls.push(['takeShots', job.id]);
      return shots;
    };
    h.deps.stages.impl.review = async (_job, opts) => {
      seen.push(opts.shots);
      throw new Error('enough');
    };
    h.job({ ...READY_JOB, stage: 'review', round: 1, reviewers });
    await h.settle();
    const asked = h.names('takeShots').length;
    h.cleanup();
    return [asked, seen[0]];
  };
  const shots = { files: ['/shots/a.png'] };
  assert.deepEqual(await review({ code: 'opus', ui: 'sonnet' }, shots), [1, shots]);
  assert.deepEqual(await review({ code: 'opus', ux: 'sonnet' }, null), [1, undefined], 'a folder with no command');
  assert.deepEqual(await review({ code: 'opus', security: 'opus' }, shots), [0, undefined]);
});

test('a job stopped while its screenshots are taken is not reviewed', async () => {
  const h = createRig();
  h.enable();
  let reviewed = 0;
  h.deps.takeShots = async (job) => {
    await h.engine.act(h.P, job.id, { op: 'stop' });
    return null;
  };
  h.deps.stages.impl.review = async () => {
    reviewed += 1;
    throw new Error('no');
  };
  h.job({ ...READY_JOB, stage: 'review', round: 1, reviewers: { ui: 'sonnet' } });
  await h.settle();
  assert.equal(h.stage('001-job'), 'stopped');
  assert.equal(reviewed, 0);
  h.cleanup();
});

test('reviewers asking for changes send the build back, and rounds used up go to the person', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.review = async () => ({
    outcome: { stage: 'review', changes: ['code', 'ux'] },
    outputs: { code: { verdict: 'CHANGES' }, ux: { verdict: 'CHANGES' }, ui: { verdict: 'PASS' } },
    costUsd: 1,
  });
  h.job({ ...READY_JOB, roundLimit: 2 });
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'needs-human');
  assert.equal(job.humanReason, 'rounds');
  assert.equal(job.round, 2);
  assert.deepEqual(job.reviews, { code: 'CHANGES', ux: 'CHANGES', ui: 'PASS' });
  h.cleanup();
});

test('the approver escalating sends the change to the person', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.approve = async () => ({
    outcome: { stage: 'approve', decision: 'ESCALATE', question: 'Is this the right API?' },
    output: { decision: 'ESCALATE' },
    costUsd: 0,
  });
  h.job({ stage: 'approve', round: 1, worktree: '/wt/job', branch: 'job/001-job' });
  await h.settle();
  assert.equal(h.get('001-job').humanReason, 'escalation');
  assert.equal(h.get('001-job').question, 'Is this the right API?');
  assert.equal(h.names('changes').length, 0, 'the rules are for a change the approver accepted');
  h.cleanup();
});

test('an approved change that removes tests goes to the person, unless the folder of the job says not to ask', async () => {
  const run = async (folder) => {
    const h = createRig();
    h.enable({ folders: { '/repo': folder } });
    h.deps.gitOps.changes = async () => [{ status: 'D', path: 'test/foo.test.js' }];
    h.job({ stage: 'approve', round: 1, worktree: '/wt/job', branch: 'job/001-job' });
    await h.settle();
    const job = h.get('001-job');
    h.cleanup();
    return job;
  };
  const asked = await run({});
  assert.equal(asked.question, 'This change needs a person: Test files were removed (test/foo.test.js).');
  assert.equal(asked.stage, 'needs-human');
  assert.notEqual((await run({ askOnTestRemoval: false })).stage, 'needs-human');
});

test('a rule of the engine sends a change the approver accepted to the person, with the question on the pull request', async () => {
  const h = createRig();
  h.enable();
  h.deps.gitOps.changes = async () => [{ status: 'M', path: '.github/workflows/ci.yml' }];
  h.deps.gitOps.packageChanges = async () => ({ dependencies: true, scripts: false });
  h.job({ stage: 'approve', round: 1, worktree: '/wt/job', branch: 'job/001-job', pr: { number: 7, url: 'https://example.test/pull/7' } });
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'needs-human');
  assert.equal(job.humanReason, 'escalation');
  assert.match(job.question, /^This change needs a person: .+; .+\.$/);
  assert.ok(!job.question.includes('..'));
  assert.deepEqual(h.names('commentIssue'), [['commentIssue', 'o/r', 7, job.question]]);
  h.cleanup();
});

test('merging alone needs a GitHub remote, not a protected base branch; without one the job ends at the pull request', async () => {
  const cases = [
    { name: 'allowed', repo: 'o/r', maxLevel: 'merge', expected: 'merging' },
    { name: 'base not protected, or not read', repo: 'o/r', maxLevel: null, expected: 'merging' },
    { name: 'local', repo: null, maxLevel: 'pr', expected: 'pr-ready' },
  ];
  for (const { name, repo, maxLevel, expected } of cases) {
    const h = createRig();
    h.state.repo = repo;
    h.state.preflight = () => ({ ok: true, local: repo === null, maxLevel, repo, items: [] });
    h.enable({ level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z' });
    h.deps.github.prView = async () => {
      throw new Error('stop at the merge');
    };
    h.job({ stage: 'approve', level: 'merge', round: 1, worktree: '/wt/job', branch: 'job/001-job', pr: { number: 7, url: 'u' } });
    await h.settle();
    const job = h.get('001-job');
    if (expected === 'merging') {
      assert.equal(job.stage, 'needs-human', name);
      assert.equal(job.resumeStage, 'merging', 'it got to the merge step');
    } else {
      assert.equal(job.stage, 'pr-ready', name);
    }
    h.cleanup();
  }
});
