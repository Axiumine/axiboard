// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge the engine makes at level merge (src/main/factory/engine-finish.ts): what GitHub must show before it, the base
// branch that must not move under the checks, a stacked job that is never merged, and a stop that reaches every effect.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig, HEAD } = require('../testing/factory-engine-rig');

const PR = { number: 7, url: 'https://example.test/pull/7' };
const MERGING = { stage: 'merging', level: 'merge', round: 1, worktree: '/wt/job', branch: 'job/001-job', pr: PR };
const view = (state, over = {}) => ({ number: 7, url: PR.url, state, isDraft: false, headRefOid: HEAD, baseRefName: 'main', mergeable: 'MERGEABLE', ...over });

/** The step's own looks at the pull request (the check at the first tick takes the first answer): then the list ends and its last answer stays. */
function views(h, ...answers) {
  const queue = [view('OPEN'), ...answers];
  h.deps.github.prView = async (repo, number) => {
    h.calls.push(['prView', repo, number]);
    return queue.length > 1 ? queue.shift() : queue[0];
  };
}

function rig() {
  const h = createRig();
  h.enable({ level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z' });
  return h;
}

/** A fake that waits until the test lets it go, and says when it started. */
function holdOn(h, name, value) {
  const { promise, release } = h.gate();
  const entered = h.gate();
  const call = async (...args) => {
    h.calls.push([name, ...args]);
    entered.release();
    await promise;
    return typeof value === 'function' ? value(...args) : value;
  };
  return { call, release, entered: entered.promise };
}

test('a draft is made ready before the merge, a pull request that is ready is not touched', async () => {
  const draft = rig();
  views(draft, view('OPEN', { isDraft: true }), view('OPEN'), view('MERGED'));
  draft.job(MERGING);
  await draft.settle();
  assert.equal(draft.stage('001-job'), 'merged');
  assert.deepEqual(draft.names('markReady'), [['markReady', 'o/r', 7]]);
  draft.cleanup();

  const ready = rig();
  views(ready, view('OPEN'), view('OPEN'), view('MERGED'));
  ready.job(MERGING);
  await ready.settle();
  assert.equal(ready.stage('001-job'), 'merged');
  assert.deepEqual(ready.names('markReady'), []);
  ready.cleanup();
});

test('GitHub is asked five times, two seconds apart, before the pushed commit is shown as the head', async () => {
  const slow = rig();
  views(slow, view('OPEN'), view('OPEN', { headRefOid: 'b'.repeat(40) }), view('OPEN', { headRefOid: 'b'.repeat(40) }), view('OPEN'), view('MERGED'));
  slow.job(MERGING);
  await slow.settle();
  assert.equal(slow.stage('001-job'), 'merged');
  assert.deepEqual(slow.names('sleep'), [
    ['sleep', 2000],
    ['sleep', 2000],
  ]);
  slow.cleanup();

  const never = rig();
  views(never, view('OPEN'), view('OPEN', { headRefOid: 'b'.repeat(40) }));
  never.job(MERGING);
  await never.settle();
  assert.equal(never.stage('001-job'), 'needs-human');
  assert.deepEqual(never.names('sleep'), [
    ['sleep', 2000],
    ['sleep', 2000],
    ['sleep', 2000],
    ['sleep', 2000],
  ]);
  assert.deepEqual(never.names('mergePr'), []);
  never.cleanup();
});

test('a pull request that is not open, still a draft or into another branch is not merged', async () => {
  const cases = [
    ['not open', view('CLOSED'), 'The pull request is not open.'],
    ['still a draft', view('OPEN', { isDraft: true }), 'The pull request is still a draft.'],
    ['another base', view('OPEN', { baseRefName: 'release' }), 'The pull request is not into main.'],
  ];
  for (const [name, answer, question] of cases) {
    const h = rig();
    views(h, view('OPEN'), answer);
    h.job(MERGING);
    await h.settle();
    const job = h.get('001-job');
    assert.equal(job.stage, 'needs-human', name);
    assert.equal(job.humanReason, 'merge', name);
    assert.equal(job.question, question, name);
    assert.deepEqual(h.names('mergePr'), [], name);
    h.cleanup();
  }
});

test('a base branch that moved while the checks ran is taken in once more, and one that keeps moving is a problem for a person', async () => {
  const once = rig();
  views(once, view('OPEN'), view('OPEN'), view('MERGED'));
  const heads = ['r2', 'r1'];
  once.deps.gitOps.remoteHead = async (...args) => {
    once.calls.push(['remoteHead', ...args]);
    return heads.shift() ?? 'r1';
  };
  once.job(MERGING);
  await once.settle();
  assert.equal(once.stage('001-job'), 'merged');
  assert.equal(once.names('runGate').length, 2, 'the checks ran again after the second sync');
  assert.equal(once.names('merge').length, 2);
  assert.equal(once.names('push').length, 1);
  once.cleanup();

  const always = rig();
  views(always, view('OPEN'));
  always.deps.gitOps.remoteHead = async () => 'r9';
  always.job(MERGING);
  await always.settle();
  const job = always.get('001-job');
  assert.equal(job.stage, 'needs-human');
  assert.equal(job.question, 'main kept moving while the checks ran.');
  assert.equal(always.names('runGate').length, 2);
  assert.deepEqual(always.names('push'), []);
  always.cleanup();
});

test('a job whose HEAD is not the tip of its branch is not pushed or merged', async () => {
  const h = rig();
  views(h, view('OPEN'));
  h.deps.gitOps.resolveRef = async (dir, ref) => (ref.startsWith('refs/heads/') ? 'c'.repeat(40) : 'r1');
  h.job(MERGING);
  await h.settle();
  assert.equal(h.get('001-job').question, 'The builder moved HEAD off the job branch, so the commit that was checked is not the branch.');
  assert.deepEqual(h.names('push'), []);
  assert.deepEqual(h.names('mergePr'), []);
  h.cleanup();
});

test('a stacked job whose parent is not merged is not merged: it goes to pr-ready with a note', async () => {
  const h = rig();
  views(h, view('OPEN', { baseRefName: 'job/000-parent' }));
  h.job({ seq: 0, id: '000-parent', stage: 'pr-ready', branch: 'job/000-parent', pr: { number: 3, url: 'u' } });
  h.job({ ...MERGING, seq: 1, parentJobId: '000-parent' });
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'pr-ready');
  assert.match(job.question, /stacked on another job that is not merged yet/);
  assert.deepEqual(h.names('runGate'), []);
  assert.deepEqual(h.names('push'), []);
  assert.deepEqual(h.names('mergePr'), []);
  h.cleanup();
});

test('a merging job whose parent was rejected goes to a person and no longer counts as stacked', async () => {
  const h = rig();
  views(h, view('OPEN'));
  h.job({ seq: 0, id: '000-parent', stage: 'rejected', branch: 'job/000-parent' });
  h.job({ ...MERGING, seq: 1, parentJobId: '000-parent' });
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'needs-human');
  assert.equal(job.humanReason, 'dependency');
  assert.equal(job.parentJobId, undefined);
  assert.deepEqual(h.names('mergePr'), []);
  h.cleanup();
});

test('a stop while the checks run, the commit is pushed, the pull request is made ready or GitHub is polled ends every effect', async () => {
  const points = [
    [
      'the checks',
      (h, hold) => {
        h.deps.runGate = async (job, purpose, opts) => {
          opts.onKill(() => h.calls.push(['killed']));
          await hold.call();
          return { report: { pass: true, exitCode: 0, seconds: 1, commit: HEAD, protected: [], scriptsChanged: false, logTail: '' }, log: 'ok\n' };
        };
      },
      ['push', 'markReady', 'mergePr'],
    ],
    [
      'the push',
      (h, hold) => {
        h.deps.gitOps.push = hold.call;
      },
      ['markReady', 'mergePr'],
    ],
    [
      'the poll',
      (h, hold) => {
        views(h, view('OPEN', { isDraft: true }), view('OPEN'));
        const original = h.deps.github.prView;
        let n = 0;
        h.deps.github.prView = async (...args) => {
          n += 1;
          return n === 3 ? hold.call() : original(...args);
        };
      },
      ['mergePr'],
    ],
  ];
  for (const [name, hook, never] of points) {
    const h = rig();
    views(h, view('OPEN', { isDraft: true }), view('OPEN'));
    const hold = holdOn(h, 'held', view('OPEN'));
    hook(h, hold);
    h.job(MERGING);
    await h.engine.tick();
    await hold.entered;
    await h.engine.act(h.P, '001-job', { op: 'stop' });
    hold.release();
    await h.settle();
    assert.equal(h.stage('001-job'), 'stopped', name);
    for (const effect of never) assert.deepEqual(h.names(effect), [], `${name}: ${effect}`);
    h.cleanup();
  }
});

test('a stop before the pull request is made ready keeps the draft', async () => {
  const h = rig();
  views(h, view('OPEN', { isDraft: true }), view('OPEN'));
  const hold = holdOn(h, 'markReady', undefined);
  h.deps.github.markReady = hold.call;
  h.job(MERGING);
  await h.engine.tick();
  await hold.entered;
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  hold.release();
  await h.settle();
  assert.deepEqual(h.names('mergePr'), []);
  assert.equal(h.stage('001-job'), 'stopped');
  h.cleanup();
});

test('a stop right before the merge call keeps the pull request open', async () => {
  const h = rig();
  views(h, view('OPEN'), view('OPEN'));
  const hold = holdOn(h, 'prView', view('OPEN'));
  const original = h.deps.github.prView;
  let looks = 0;
  h.deps.github.prView = async (...args) => {
    looks += 1;
    return looks === 3 ? hold.call(...args) : original(...args);
  };
  h.job(MERGING);
  await h.engine.tick();
  await hold.entered;
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  hold.release();
  await h.settle();
  assert.deepEqual(h.names('mergePr'), []);
  h.cleanup();
});

test('without a sleep from the wiring the engine waits with a timer of its own, and a pull request that is right at once needs none', async () => {
  const h = rig();
  h.deps.sleep = undefined;
  views(h, view('OPEN'), view('OPEN'), view('MERGED'));
  h.job(MERGING);
  await h.settle();
  assert.equal(h.stage('001-job'), 'merged');
});

const SEVEN = (h) => {
  h.deps.github.prView = async (repo, number) => {
    h.calls.push(['prView', repo, number]);
    return view(number === 7 ? 'MERGED' : 'OPEN', { number });
  };
};
const CHILD = { seq: 2, stage: 'pr-ready', worktree: '/wt/child', branch: 'job/002-job', pr: { number: 8, url: 'u' }, parentJobId: '001-job' };

test('a child that is stopped while the engine looks at its repository is not moved onto the base branch', async () => {
  const h = rig();
  SEVEN(h);
  let armed = false;
  let done = false;
  h.deps.gitOps.removeWorktree = async () => {
    armed = true;
    return { branchError: null };
  };
  const repoOf = h.deps.repoOf;
  h.deps.repoOf = async (...args) => {
    if (armed && !done) {
      done = true;
      await h.engine.act(h.P, '002-job', { op: 'stop' });
    }
    return repoOf(...args);
  };
  h.job({ seq: 1, ...MERGING });
  h.job(CHILD);
  await h.settle();
  assert.equal(h.stage('001-job'), 'merged');
  assert.equal(h.stage('002-job'), 'stopped');
  assert.deepEqual(h.names('editBase'), []);
  assert.deepEqual(h.names('push'), []);
  h.cleanup();
});

test('a child that is stopped while the base branch is merged into it is not pushed', async () => {
  const h = rig();
  SEVEN(h);
  h.deps.gitOps.merge = async (dir, ref) => {
    h.calls.push(['merge', dir, ref]);
    if (dir === '/wt/child') await h.engine.act(h.P, '002-job', { op: 'stop' });
    return { ok: true };
  };
  h.job({ seq: 1, ...MERGING });
  h.job(CHILD);
  await h.settle();
  assert.equal(h.stage('002-job'), 'stopped');
  assert.deepEqual(h.names('editBase'), [['editBase', 'o/r', 8, 'main']]);
  assert.deepEqual(h.names('push'), []);
  h.cleanup();
});
