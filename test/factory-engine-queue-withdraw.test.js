// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a factory job sent to the merge queue and no longer waits for (engine-queued.ts, sweepQueued): taken back at once,
// told when it lands anyway, set aside while the queue is off. And only the commit that passed the checks is sent.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rig, waiting, entry, QueueError, HEAD, NEXT, LANDED, MERGING, RECORD, WAITING } = require('../testing/factory-engine-queue-rig');

const soon = () => new Promise((resolve) => setImmediate(resolve));
const HOLDS = 'The merge queue still holds an earlier commit of this job, so the engine leaves the merge to you.';
const ASIDE = { ...RECORD, left: true };
const told = (h, start) => h.notices().filter((text) => text.startsWith(start));

/** The entry lands although the queue did not let it go before. */
const land = (q) => Object.assign(q.entries[0], { state: 'landed', landedCommit: LANDED });

test('stopped or rejected while the queue checks its commit: the card says so, and a landing ends the job as merged', async () => {
  for (const [action, stage] of [
    [{ op: 'stop' }, 'stopped'],
    [{ op: 'reject', reason: 'no' }, 'rejected'],
  ]) {
    const { h, q, later, get } = waiting({}, { state: 'verifying' });
    h.deps.github.commitChecks = async () => ({ state: 'pending', commit: LANDED, failed: [] });
    await h.engine.act(h.P, '001-job', action);
    await h.settle();
    assert.equal(get().stage, stage);
    assert.equal(get().waitsFor, 'queue');
    assert.deepEqual(get().recovery.queued, RECORD);
    land(q);
    await later(50 * 60_000);
    assert.equal(get().stage, 'merged', stage);
    assert.equal(get().recovery.queued, undefined);
    assert.equal(get().waitsFor, undefined);
    assert.equal(told(h, `merged-alone|Landed on main although the job was ${stage}: Item t1.`).length, 1);
    assert.equal(h.store.note(h.P, 'watched')[0].commit, LANDED);
    assert.equal(h.names('planOps').length, 1);
    h.cleanup();
  }
});

test('a commit held for a stopped job is taken back once the queue lets it go', async () => {
  const { h, q, later, get } = waiting({}, { state: 'verifying' });
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  await h.settle();
  q.entries[0].state = 'queued';
  await later();
  assert.deepEqual(q.cancelled, ['e1']);
  assert.equal(get().stage, 'stopped');
  assert.equal(get().recovery.queued, undefined);
  assert.equal(get().waitsFor, undefined);
  h.cleanup();
});

test('a stopped job that goes on waits for its commit again', async () => {
  const { h, get } = waiting({}, { state: 'verifying' });
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  await h.settle();
  await h.engine.act(h.P, '001-job', { op: 'retry' });
  await h.settle();
  assert.equal(get().stage, 'merging');
  assert.equal(get().waitsFor, 'queue');
  assert.deepEqual(get().recovery.queued, RECORD);
  h.cleanup();
});

test('an entry the queue no longer lists landed when its events say so', async () => {
  const { h, q, get } = rig();
  q.events = [{ kind: 'landed', entryId: 'e1', commit: LANDED }];
  h.job({ ...WAITING, stage: 'stopped', resumeStage: 'merging' });
  await h.settle();
  assert.equal(get().stage, 'merged');
  h.cleanup();
});

test('a record another look took care of is left as it is', async () => {
  const { h, q, get } = waiting();
  h.deps.queue.engine.cancel = async () => {
    q.entries = [];
    h.store.saveJob({ ...get(), recovery: {} });
  };
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  await h.settle();
  assert.equal(get().stage, 'stopped');
  assert.deepEqual(get().recovery, {});
  h.cleanup();
});

test('lowering what a job may do takes its commit back at once, also with every slot taken', async () => {
  const cases = [(h) => h.engine.revoke(h.P, 'merge'), (h) => h.engine.setAutonomy(h.P, 'assisted'), (h) => h.engine.saveSettings(h.P, { autonomy: 'assisted' })];
  for (const lower of cases) {
    const { h, q, get } = waiting();
    h.enable({ level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z', concurrency: 1 });
    const hold = h.gate();
    h.deps.stages.impl.build = () => hold.promise;
    h.job({ stage: 'build', round: 1, worktree: '/wt/two', branch: 'job/002-job' });
    await h.engine.tick();
    await soon();
    await h.engine.tick();
    assert.deepEqual(q.cancelled, []);
    await lower(h);
    await soon();
    assert.deepEqual(q.cancelled, ['e1']);
    assert.equal(get().recovery.queued, undefined);
    hold.release({ outcome: { stage: 'build', status: 'BLOCKED', blocked: 'x' }, output: { status: 'BLOCKED', summary: [], changes: [], acceptance: [], validation: [], log: '', blocked: 'x' }, costUsd: 0 });
    await h.settle();
    assert.equal(get().stage, 'pr-ready');
    h.cleanup();
  }
});

test('the queue turned off while it checks the commit: after feedback the job merges as without a queue', async () => {
  const { h, q, later, get } = waiting({}, { state: 'verifying' });
  h.deps.github.mergePr = async () => {
    q.pr = { state: 'MERGED', mergeCommit: LANDED };
  };
  q.on = null;
  await h.settle();
  assert.equal(get().stage, 'needs-human');
  await h.engine.act(h.P, '001-job', { op: 'feedback', text: 'again' });
  await later();
  await later();
  assert.equal(get().stage, 'merged');
  assert.equal(get().recovery.queued, undefined);
  h.cleanup();
});

test('a commit set aside that lands later is told and ends the job', async () => {
  const { h, q, later, get } = waiting({}, { state: 'verifying' });
  q.on = null;
  await h.settle();
  land(q);
  await later();
  assert.equal(get().stage, 'merged');
  assert.equal(told(h, 'merged-alone|Landed on main although the job had left the merge').length, 1);
  h.cleanup();
});

test('the queue on again: the commit set aside is taken up again, and another one is not sent beside it', async () => {
  const same = rig();
  same.q.entries.push(entry({ state: 'verifying' }));
  same.h.job({ ...MERGING, recovery: { queued: ASIDE } });
  await same.h.settle();
  assert.equal(same.get().waitsFor, 'queue');
  assert.deepEqual(same.get().recovery.queued, RECORD);
  assert.deepEqual(same.q.submitted, []);
  same.h.cleanup();

  const other = rig();
  other.q.head = NEXT;
  other.q.entries.push(entry({ state: 'verifying' }));
  other.h.job({ ...MERGING, recovery: { queued: ASIDE } });
  await other.h.settle();
  assert.equal(other.get().stage, 'pr-ready');
  assert.equal(other.get().question, HOLDS);
  assert.deepEqual(other.q.submitted, []);
  other.h.cleanup();

  const freed = rig();
  freed.q.head = NEXT;
  freed.q.entries.push(entry({ id: 'old' }));
  const cancel = freed.h.deps.queue.engine.cancel;
  let tries = 0;
  freed.h.deps.queue.engine.cancel = async (...args) => {
    tries += 1;
    if (tries === 1) throw new QueueError('busy', 'busy');
    return cancel(...args);
  };
  freed.h.job({ ...MERGING, recovery: { queued: { ...ASIDE, entry: 'old' } } });
  await freed.h.settle();
  assert.deepEqual(freed.q.cancelled, ['old']);
  assert.equal(freed.get().recovery.queued.commit, NEXT);
  freed.h.cleanup();
});

test('a commit made in the worktree after the checks is not sent before it passes them', async () => {
  const { h, q, later, get } = rig();
  let asked = 0;
  h.deps.github.mergeState = async () => {
    asked += 1;
    if (asked === 1) q.head = NEXT;
    return 'CLEAN';
  };
  h.job(MERGING);
  await later();
  await later();
  assert.equal(q.submitted.length, 1);
  assert.equal(get().recovery.queued.commit, NEXT);
  assert.equal(h.names('runGate').length, 2);
  h.cleanup();
});

/** The worktree moves while the commit is sent, so the queue takes another one; `after` runs on its entry. */
function movingAtSend(after = () => {}) {
  const made = rig();
  const { submit } = made.h.deps.queue.engine;
  made.h.deps.queue.engine.submit = async (...args) => {
    const first = made.q.head === HEAD;
    made.q.head = NEXT;
    const sent = await submit(...args);
    if (first) after(made.q.entries[0]);
    return sent;
  };
  made.h.job(MERGING);
  return made;
}

test('a commit the queue took that is not the checked one is cancelled, and the merge step starts again', async () => {
  const { h, q, later, get } = movingAtSend();
  await later();
  await later();
  assert.deepEqual(q.cancelled, ['e1']);
  assert.equal(q.submitted.length, 2);
  assert.deepEqual(get().recovery.queued, { commit: NEXT, entry: 'e2', tests: 0 });
  h.cleanup();
});

test('one the queue does not let go is set aside, and a person is asked', async () => {
  const { h, get } = movingAtSend((made) => {
    made.state = 'verifying';
  });
  await h.settle();
  assert.equal(get().stage, 'needs-human');
  assert.equal(get().question, 'The merge queue took a commit that was not checked, and did not let it go.');
  assert.deepEqual(get().recovery.queued, { commit: NEXT, entry: 'e1', tests: 0, left: true });
  h.cleanup();
});

test('GitHub has its own minutes to say the pull request may be merged, however long the checks took', async () => {
  const { h, q, later, get } = rig();
  let checks = 'pending';
  h.deps.github.prChecks = async () => ({ state: checks, commit: q.head, failed: [] });
  h.job(MERGING);
  await h.settle();
  await later(119 * 60_000);
  checks = 'pass';
  q.merge = 'UNKNOWN';
  await later(90_000);
  assert.equal(get().stage, 'merging');
  assert.equal(get().waitsFor, 'checks');
  assert.notEqual(get().recovery.awaiting.unmergeable, undefined);
  q.merge = 'CLEAN';
  await later(90_000);
  assert.equal(get().waitsFor, 'queue');
  assert.equal(q.submitted.length, 1);
  h.cleanup();
});

test('checks that run again end the wait for GitHub to allow the merge', async () => {
  const { h, q, later, get } = rig();
  let checks = 'pass';
  h.deps.github.prChecks = async () => ({ state: checks, commit: q.head, failed: [] });
  q.merge = '';
  h.job(MERGING);
  await h.settle();
  checks = 'pending';
  await later(90_000);
  assert.equal(get().recovery.awaiting.unmergeable, undefined);
  h.cleanup();
});

test('a person who merges the pull request while the commit waits gets the plain notice, and the entry goes', async () => {
  for (const events of [[], [{ kind: 'cancelled', entryId: 'e1', commit: HEAD }]]) {
    const { h, q, get } = events.length === 0 ? waiting() : rig();
    if (events.length > 0) h.job(WAITING);
    q.events = [...events];
    q.pr = { state: 'MERGED', mergeCommit: LANDED };
    await h.settle();
    assert.equal(get().stage, 'merged');
    assert.equal(get().recovery.queued, undefined);
    assert.deepEqual(told(h, 'merged'), ['merged|Merged: Item t1']);
    assert.ok(!h.store.note(h.P, 'watched'));
    h.cleanup();
  }
});

test("a pull request shown merged is told as the queue's once the queue says it landed", async () => {
  const slow = waiting({}, { state: 'verifying' });
  slow.q.pr = { state: 'MERGED', mergeCommit: LANDED };
  await slow.h.settle();
  assert.equal(slow.get().stage, 'merging');
  land(slow.q);
  await slow.later();
  assert.equal(told(slow.h, 'merged-alone|Merged by itself').length, 1);
  slow.h.cleanup();

  const dropped = rig();
  dropped.q.events = [{ kind: 'landed', entryId: 'e1', commit: LANDED }];
  dropped.q.pr = { state: 'MERGED' };
  dropped.h.job(WAITING);
  await dropped.h.settle();
  assert.equal(told(dropped.h, 'merged-alone|Merged by itself').length, 1);
  dropped.h.cleanup();

  for (const options of [{ queue: false }, undefined]) {
    const { h, q, get } = rig(options);
    q.on = null;
    q.entries.push(entry({ state: 'verifying' }));
    q.pr = { state: 'MERGED', mergeCommit: LANDED };
    h.job(WAITING);
    await h.settle();
    assert.equal(get().stage, 'merged');
    h.cleanup();
  }
});

test('a job lowered while the queue is being asked takes its commit back, or ends as merged when it just landed', async () => {
  for (const lands of [false, true]) {
    const { h, q, get } = waiting();
    const { engine } = h.deps.queue;
    const status = engine.status.bind(engine);
    engine.status = async (...args) => {
      if (get().level !== 'pr') h.store.saveJob({ ...get(), level: 'pr' });
      return status(...args);
    };
    if (lands) {
      engine.cancel = async () => {
        land(q);
        throw new QueueError('refused', 'This entry has landed already.');
      };
    }
    await h.settle();
    assert.equal(get().stage, lands ? 'merged' : 'pr-ready');
    h.cleanup();
  }
});

/** The job's record without the id of its entry: the app stopped between the send and the note. */
function forgetEntry({ h, get }) {
  const queued = { ...get().recovery.queued };
  delete queued.entry;
  h.store.saveJob({ ...get(), recovery: { ...get().recovery, queued } });
}

test('an entry that was sent and not noted is found by its commit when the job is stopped', async () => {
  const w = waiting();
  forgetEntry(w);
  await w.h.engine.act(w.h.P, '001-job', { op: 'stop' });
  await w.h.settle();
  assert.deepEqual(w.q.cancelled, ['e1']);
  w.h.cleanup();
});

test('a pull request shown merged ends the job also when the queue knows nothing of its commit, or not which commit landed', async () => {
  for (const noted of [false, true]) {
    const w = rig();
    w.h.job(WAITING);
    if (!noted) forgetEntry(w);
    w.q.events = noted ? [{ kind: 'landed', entryId: 'e1', commit: null }] : [];
    w.q.pr = { state: 'MERGED', mergeCommit: LANDED };
    await w.h.settle();
    assert.equal(w.get().stage, 'merged');
    w.h.cleanup();
  }
});
