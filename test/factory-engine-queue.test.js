// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A factory job of a repository whose merge queue is on (src/main/factory/engine-queue.ts, engine-queued.ts): it passes
// every check as before, then its commit goes to the queue once; landed it is merged, rejected the builder has it back,
// withdrawn or with the queue off a person is asked. Where the queue is off nothing changes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rig, waiting, entry, reference, QueueError, HEAD, NEXT, LANDED, MERGING, RECORD, WAITING } = require('../testing/factory-engine-queue-rig');

test('the job passes every check, then its commit goes to the queue once, and it waits', async () => {
  const { h, q, later, get } = rig();
  h.job(MERGING);
  await h.settle();
  assert.equal(get().stage, 'merging');
  assert.equal(get().waitsFor, 'queue');
  assert.deepEqual(get().recovery.queued, RECORD);
  assert.deepEqual(q.submitted, [{ folder: '/wt/job', session: reference('001-job'), owner: 'factory' }]);
  assert.equal(h.names('runGate').length, 1);
  assert.equal(h.names('push').length, 1);
  assert.deepEqual(h.names('mergePr'), []);
  await later();
  await later();
  assert.equal(q.submitted.length, 1);
  assert.equal(get().stage, 'merging');
  h.cleanup();
});

test('several jobs wait in the queue at the same time, and none takes a slot', async () => {
  const { h, q, later, get } = rig();
  h.enable({ level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z', concurrency: 1 });
  h.job(MERGING);
  h.job({ ...MERGING, worktree: '/wt/two', branch: 'job/002-job' });
  h.job({ stage: 'queued' });
  await h.settle();
  await later();
  assert.equal(get().waitsFor, 'queue');
  assert.equal(get('002-job').waitsFor, 'queue');
  assert.deepEqual(
    q.submitted.map((one) => one.session),
    [reference('001-job'), reference('002-job')],
  );
  assert.notEqual(h.stage('003-job'), 'queued');
  h.cleanup();
});

test('landed: the job is merged as after a merge of its own, and the landed commit is watched', async () => {
  const { h, q, later, get } = rig();
  h.deps.github.commitChecks = async () => ({ state: 'pending', commit: LANDED, failed: [] });
  h.job(MERGING);
  await h.settle();
  Object.assign(q.entries[0], { state: 'landed', landedCommit: LANDED });
  await later();
  assert.equal(get().stage, 'merged');
  assert.equal(get().waitsFor, undefined);
  assert.equal(get().recovery.queued, undefined);
  assert.ok(h.notices().some((text) => text.startsWith('merged-alone|Merged by itself into main')));
  assert.equal(h.store.note(h.P, 'watched')[0].commit, LANDED);
  assert.deepEqual(h.names('mergePr'), []);
  h.cleanup();
});

test('a pull request GitHub shows merged is landed; one that was closed takes the commit back and ends the job', async () => {
  for (const mergeCommit of [LANDED, undefined]) {
    const merged = waiting();
    merged.q.pr = { state: 'MERGED', mergeCommit };
    await merged.h.settle();
    assert.equal(merged.get().stage, 'merged');
    assert.equal(merged.get().recovery.queued, undefined);
    merged.h.cleanup();
  }

  const closed = waiting();
  closed.q.pr = { state: 'CLOSED' };
  await closed.h.settle();
  assert.equal(closed.get().stage, 'rejected');
  assert.deepEqual(closed.q.cancelled, ['e1']);
  closed.h.cleanup();
});

test('a restart adopts the entry that was sent and not noted, and sends again only what never left', async () => {
  const adopted = rig();
  adopted.q.entries.push(entry({ id: 'kept' }), entry({ id: 'gone', state: 'rejected', reason: 'cancelled' }));
  adopted.h.job({ ...MERGING, waitsFor: 'queue', recovery: { queued: { commit: HEAD, tests: 0 } } });
  await adopted.h.settle();
  assert.deepEqual(adopted.q.submitted, []);
  assert.equal(adopted.get().waitsFor, 'queue');
  assert.equal(adopted.get().recovery.queued.entry, 'kept');
  adopted.h.cleanup();

  const found = rig();
  found.q.entries.push(entry({ id: 'kept' }));
  found.h.job(MERGING);
  await found.h.settle();
  assert.deepEqual(found.q.submitted, []);
  assert.equal(found.get().recovery.queued.entry, 'kept');
  found.h.cleanup();

  const never = rig();
  never.h.job({ ...MERGING, waitsFor: 'queue', recovery: { queued: { commit: HEAD, tests: 0 } } });
  await never.later();
  assert.equal(never.q.submitted.length, 1);
  assert.equal(never.get().waitsFor, 'queue');
  never.h.cleanup();
});

test('rejected by the check of the queue: the builder gets the output, within the rounds of a merge', async () => {
  const cases = [
    ['check-failed', [{ summary: 'check failed', log: 'not ok 1' }], 'too slow', /check failed\nnot ok 1/],
    ['timeout', [], 'too slow', /too slow/],
    ['timeout', [], null, /^\n\n$/],
  ];
  for (const [reason, cards, summary, written] of cases) {
    const { h, q, get, holdBuilder } = waiting({}, { state: 'rejected', reason, summary });
    q.cards = cards;
    holdBuilder();
    await h.settle();
    assert.equal(get().stage, 'build', reason);
    assert.equal(get().round, 2);
    assert.equal(get().recovery.mergeRounds, 1);
    assert.equal(get().recovery.queued, undefined);
    assert.deepEqual(q.cancelled, ['e1']);
    assert.match(h.deps.files.read(h.P, '001-job', 'round-1/queue-checks.log'), written);
    assert.match(h.deps.files.read(h.P, '001-job', 'round-1/review-merge.md'), /merge queue rejected the commit/);
    h.cleanup();
  }

  const spent = waiting({}, { state: 'rejected', reason: 'check-failed' }, { recovery: { queued: RECORD, mergeRounds: 2 } });
  spent.q.failCancel = new QueueError('refused', 'no');
  await spent.h.settle();
  assert.equal(spent.get().stage, 'needs-human');
  assert.equal(spent.get().question, 'The merge queue rejected the commit: the check failed.');
  spent.h.cleanup();
});

test('rejected by a conflict: the base branch comes into the branch, where the builder can solve it', async () => {
  const open = waiting({}, { state: 'rejected', reason: 'conflict' });
  open.h.deps.gitOps.merge = async () => ({ ok: false, conflict: 'x', files: ['a.ts'] });
  open.holdBuilder();
  await open.h.settle();
  assert.equal(open.get().stage, 'build');
  assert.match(open.h.deps.files.read(open.h.P, '001-job', 'round-1/review-merge.md'), /a\.ts/);
  open.h.cleanup();

  const same = waiting({}, { state: 'rejected', reason: 'conflict' });
  await same.h.settle();
  assert.equal(same.get().stage, 'needs-human');
  assert.equal(same.get().question, 'The merge queue found a conflict that merging main into the branch does not show.');
  same.h.cleanup();

  const moved = waiting({}, { state: 'rejected', reason: 'conflict' });
  moved.q.head = NEXT;
  await moved.later();
  assert.equal(moved.get().waitsFor, 'queue');
  assert.equal(moved.get().recovery.queued.commit, NEXT);
  assert.equal(moved.q.submitted.length, 1);
  moved.h.cleanup();
});

test('withdrawn, or rejected for another reason: a person is asked and nothing is sent again', async () => {
  const cases = [
    ['cancelled', 'The commit of this job was withdrawn from the merge queue.'],
    ['dependency', 'The merge queue rejected the commit: an entry it waits for did not land.'],
  ];
  for (const [reason, question] of cases) {
    const { h, q, get } = waiting({}, { state: 'rejected', reason });
    await h.settle();
    assert.equal(get().stage, 'needs-human', reason);
    assert.equal(get().humanReason, 'merge');
    assert.equal(get().question, question);
    assert.deepEqual(q.submitted, []);
    h.cleanup();
  }
});

test('an entry the queue no longer lists is what its events say', async () => {
  const landed = rig();
  landed.q.events = [
    { kind: 'landed', entryId: 'e1', commit: LANDED },
    { kind: 'landed', entryId: 'other', commit: HEAD },
  ];
  landed.h.job(WAITING);
  await landed.h.settle();
  assert.equal(landed.get().stage, 'merged');
  landed.h.cleanup();

  const gone = rig();
  gone.q.events = [{ kind: 'cancelled', entryId: 'e1', commit: HEAD }];
  gone.h.job(WAITING);
  await gone.h.settle();
  assert.equal(gone.get().stage, 'needs-human');
  assert.equal(gone.get().question, 'The commit of this job was withdrawn from the merge queue.');
  gone.h.cleanup();
});

test('the queue was turned off: the commit is taken back and a person is asked', async () => {
  const off = waiting();
  off.q.on = null;
  await off.h.settle();
  assert.equal(off.get().stage, 'needs-human');
  assert.match(off.get().question, /turned off/);
  assert.deepEqual(off.q.cancelled, ['e1']);
  assert.equal(off.get().recovery.queued, undefined);
  off.h.cleanup();

  const held = waiting({}, { state: 'verifying' });
  held.q.on = null;
  await held.h.settle();
  assert.equal(held.get().stage, 'needs-human');
  assert.equal(held.get().waitsFor, undefined);
  assert.deepEqual(held.get().recovery.queued, { ...RECORD, left: true });
  assert.ok(held.h.logs().some((line) => /did not let its commit go/.test(String(line))));
  held.q.entries[0].state = 'queued';
  await held.later();
  assert.deepEqual(held.q.cancelled, ['e1']);
  assert.equal(held.get().recovery.queued, undefined);
  held.h.cleanup();

  const late = waiting({}, { state: 'landed' });
  late.q.on = null;
  await late.h.settle();
  assert.equal(late.get().stage, 'merged');
  late.h.cleanup();
});

test('a queue that gave up or lands elsewhere asks a person; an entry it is verifying is waited for', async () => {
  const gaveUp = waiting({ state: { gaveUp: 'push refused' } });
  await gaveUp.h.settle();
  assert.equal(gaveUp.get().question, 'The merge queue gave up verifying: look at its Queue tab.');
  gaveUp.h.cleanup();

  const elsewhere = waiting();
  elsewhere.q.target = 'release';
  await elsewhere.h.settle();
  assert.equal(elsewhere.get().question, 'The merge queue would now land on release, not on main.');
  elsewhere.h.cleanup();

  const busy = waiting({ state: { gaveUp: '' } }, { state: 'verifying' });
  await busy.h.settle();
  assert.equal(busy.get().stage, 'merging');
  assert.equal(busy.get().waitsFor, 'queue');
  busy.h.cleanup();
});

test('a job that may no longer merge alone takes its commit back', async () => {
  const lowered = waiting({}, {}, { level: 'pr' });
  await lowered.h.settle();
  assert.equal(lowered.get().stage, 'pr-ready');
  assert.match(lowered.get().question, /turned off for this job/);
  assert.deepEqual(lowered.q.cancelled, ['e1']);
  lowered.h.cleanup();

  const unconsented = waiting();
  unconsented.h.enable({ level: 'merge' });
  await unconsented.h.settle();
  assert.equal(unconsented.get().stage, 'pr-ready');
  assert.deepEqual(unconsented.q.cancelled, ['e1']);
  unconsented.h.cleanup();
});

test('stop, Stop all and Pause take the commit back before it lands', async () => {
  const stopped = waiting();
  await stopped.h.engine.act(stopped.h.P, '001-job', { op: 'stop' });
  await stopped.h.settle();
  assert.equal(stopped.get().stage, 'stopped');
  assert.deepEqual(stopped.q.cancelled, ['e1']);
  stopped.h.cleanup();

  const all = waiting();
  all.h.engine.stopAll(all.h.P);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(all.q.cancelled, ['e1']);
  all.h.cleanup();

  const paused = waiting();
  paused.h.engine.pause(paused.h.P, true);
  await paused.h.settle();
  assert.equal(paused.get().stage, 'merging');
  assert.equal(paused.get().waitsFor, undefined);
  assert.deepEqual(paused.q.cancelled, ['e1']);
  paused.h.engine.pause(paused.h.P, false);
  await paused.later();
  assert.equal(paused.q.submitted.length, 1);
  paused.h.cleanup();
});

test('a queue that cannot take the job is said before the checks run, and nothing is merged', async () => {
  const cases = [
    [{ target: 'merge-queue' }, /lands on merge-queue, not on main/],
    [{ target: null }, /lands on another branch/],
    [{ strategy: 'cherry-pick' }, /cherry-pick/],
  ];
  for (const [state, question] of cases) {
    const { h, q, get } = rig({ state });
    h.job(MERGING);
    await h.settle();
    assert.equal(get().stage, 'pr-ready');
    assert.match(get().question, question);
    assert.deepEqual([h.names('runGate'), h.names('push'), h.names('mergePr'), q.submitted], [[], [], [], []]);
    h.cleanup();
  }

  const changed = rig();
  changed.h.deps.runGate = async () => {
    changed.q.on = { target: 'main', strategy: 'cherry-pick', gaveUp: null };
    return { report: { pass: true, exitCode: 0, seconds: 1, commit: HEAD, protected: [], scriptsChanged: false, logTail: '' }, log: 'ok\n' };
  };
  changed.h.job(MERGING);
  await changed.h.settle();
  assert.equal(changed.get().stage, 'pr-ready');
  assert.deepEqual(changed.q.submitted, []);
  changed.h.cleanup();
});

test('where the queue is off the engine merges the pull request as before', async () => {
  const { h, q, get } = rig();
  q.on = null;
  h.deps.github.mergePr = async () => {
    q.pr = { state: 'MERGED', mergeCommit: LANDED };
  };
  h.job(MERGING);
  await h.settle();
  assert.equal(get().stage, 'merged');
  assert.deepEqual(q.submitted, []);
  h.cleanup();
});

test('a commit is sent only when GitHub says the pull request may be merged now', async () => {
  for (const state of ['BLOCKED', '']) {
    const { h, q, later, get } = rig();
    q.merge = state;
    h.job(MERGING);
    await h.settle();
    assert.equal(get().waitsFor, 'checks');
    await later(11 * 60_000);
    assert.equal(get().stage, 'pr-ready');
    assert.match(get().question, state === '' ? /no answer/ : /BLOCKED/);
    assert.deepEqual(q.submitted, []);
    h.cleanup();
  }
});

test("a conflict found at the send takes the base branch in again; another refusal is a person's", async () => {
  const conflict = rig();
  let remote = 'r1';
  conflict.h.deps.gitOps.remoteHead = async () => remote;
  conflict.q.failSubmit = new QueueError('preflight-conflict', 'conflicts');
  const submit = conflict.h.deps.queue.engine.submit;
  conflict.h.deps.queue.engine.submit = async (...args) => {
    const refusing = conflict.q.failSubmit !== null;
    // The base branch moved while the commit was on its way.
    if (refusing) remote = 'r2';
    try {
      return await submit(...args);
    } finally {
      conflict.q.failSubmit = null;
      if (refusing) conflict.h.deps.gitOps.resolveRef = async (_dir, ref) => (ref.startsWith('refs/remotes/') ? remote : conflict.q.head);
    }
  };
  conflict.h.job(MERGING);
  await conflict.later();
  assert.equal(conflict.q.submitted.length, 1);
  assert.equal(conflict.get().waitsFor, 'queue');
  conflict.h.cleanup();

  const refused = rig();
  refused.q.failSubmit = new QueueError('dirty', 'Commit the changes of this worktree first.');
  refused.h.job(MERGING);
  await refused.h.settle();
  assert.equal(refused.get().stage, 'needs-human');
  assert.equal(refused.get().question, 'Commit the changes of this worktree first.');
  refused.h.cleanup();
});

test('a conflict at the send that no merge shows asks a person, and is not tried for ever', async () => {
  const { h, q, get } = rig();
  q.failSubmit = new QueueError('preflight-conflict', 'conflicts');
  h.job(MERGING);
  await h.settle();
  assert.equal(get().stage, 'needs-human');
  assert.equal(get().question, 'The merge queue found a conflict that merging main into the branch does not show.');
  assert.equal(get().recovery.queued, undefined);
  h.cleanup();
});

test('a withdrawn commit gets no second opinion, so it is not sent again', async () => {
  const { h, q, get } = waiting({}, { state: 'rejected', reason: 'cancelled' });
  h.enable({ level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z', rules: { recover: true } });
  await h.settle();
  assert.equal(get().stage, 'needs-human');
  assert.deepEqual([h.names('stage:opinion'), q.submitted], [[], []]);
  h.cleanup();
});

test('a paused project keeps the record of a commit that landed, and ends the job when it goes on', async () => {
  const { h, later, get } = waiting({}, { state: 'landed' });
  h.engine.pause(h.P, true);
  await h.settle();
  assert.deepEqual(get().recovery.queued, RECORD);
  h.engine.pause(h.P, false);
  await later();
  assert.equal(get().stage, 'merged');
  h.cleanup();
});

test('a record without a queue to ask goes to a person', async () => {
  const { h, get } = rig({ queue: false });
  h.job(WAITING);
  await h.settle();
  assert.equal(get().stage, 'needs-human');
  assert.deepEqual(get().recovery.queued, { ...RECORD, left: true });
  h.cleanup();

  const local = waiting();
  local.h.state.repo = null;
  await local.h.settle();
  assert.equal(local.get().stage, 'needs-human');
  local.h.cleanup();
});

test('an entry that lands while it is being taken back ends the job as merged', async () => {
  const { h, q, get } = waiting({}, {}, { level: 'pr' });
  h.deps.queue.engine.cancel = async () => {
    Object.assign(q.entries[0], { state: 'landed', landedCommit: LANDED });
    throw new QueueError('refused', 'This entry has landed already.');
  };
  await h.settle();
  assert.equal(get().stage, 'merged');
  h.cleanup();
});

test('a factory turned off takes back what waits, also an entry the queue no longer lists', async () => {
  const { h, q, get } = rig();
  q.failCancel = new QueueError('not-found', 'no');
  h.job(WAITING);
  h.enable({ enabled: false });
  await h.settle();
  assert.equal(get().stage, 'merging');
  assert.equal(get().recovery.queued, undefined);
  h.cleanup();
});

test('a cancel the queue refuses for an entry that is over still lets the job go', async () => {
  for (const state of ['rejected', 'landed']) {
    const { h, q, get } = waiting({}, { state });
    q.failCancel = new QueueError('refused', 'no');
    await h.engine.act(h.P, '001-job', { op: 'stop' });
    await h.settle();
    assert.equal(get().recovery.queued, undefined, state);
    h.cleanup();
  }
});
