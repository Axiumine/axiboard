// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The night shift (agents/night-shift.ts) over its real queue: what starts when, what a session that is over becomes,
// and what happens to what the user changes while a look goes on.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { unattendedDatabase, nightItem } = require('./helpers/unattended-db');

const { NightShift } = require(paths.file('src/main/agents/night-shift.ts'));
const { NightStore } = require(paths.file('src/main/agents/night-store.ts'));

const MINUTE = 60_000;

/** @param {Record<string, unknown>} [more] */
function world(more = {}) {
  const w = { time: 5000, starts: [], stopped: [], errors: [], changes: 0, states: {}, outcomes: { commits: 1, limitReached: false } };
  w.store = new NightStore(unattendedDatabase());
  w.shift = new NightShift({
    store: w.store,
    held: async () => null,
    start: async (item) => {
      w.starts.push(item.id);
      return { sessionId: `s-${item.id}`, branch: `night/${item.id}` };
    },
    gone: () => null,
    outcome: async () => w.outcomes,
    stopped: (items) => w.stopped.push(items.map((item) => [item.id, item.status])),
    sessionState: (id) => w.states[id] ?? 'working',
    changed: () => w.changes++,
    now: () => w.time,
    log: { error: (...args) => w.errors.push(args) },
    ...more,
  });
  w.add = (...items) => w.shift.add(items.map((one) => nightItem(one)));
  w.get = (id = 'n1') => w.store.get(id);
  return w;
}

/** A promise a test resolves by hand, to act while a look waits. */
function gate() {
  let open;
  const promise = new Promise((resolve) => (open = resolve));
  return { promise, open };
}

test('an item is not started before its time, and at its time it runs on the branch of its session', async () => {
  const w = world();
  w.add({ startAt: 6000 });
  await w.shift.tick();
  assert.deepEqual(w.starts, []);
  w.time = 6000;
  await w.shift.tick();
  const item = w.get();
  assert.deepEqual([item.status, item.sessionId, item.branch, item.detail, item.startedAt], ['running', 's-n1', 'night/n1', '', 6000]);
  assert.equal(w.shift.list().length, 1);
  assert.deepEqual(w.stopped, []);
});

test('no more of a batch run at once than it asked for, and another batch is not held by it', async () => {
  const w = world();
  w.add({ id: 'a', parallel: 2 }, { id: 'b', parallel: 2 }, { id: 'c', parallel: 2 }, { id: 'd', batchId: 'other' });
  await w.shift.tick();
  assert.deepEqual(w.starts, ['a', 'b', 'd']);
  w.states['s-a'] = 'ended';
  await w.shift.tick();
  assert.deepEqual(w.starts, ['a', 'b', 'd', 'c']);
});

test('an item whose time ran out is missed, with why it was held when it was, and the user is told once', async () => {
  const w = world({ held: async (item) => (item.id === 'held' ? 'The quota reserve holds it.' : null) });
  w.add({ id: 'held', until: 6000 });
  await w.shift.tick();
  assert.equal(w.get('held').detail, 'The quota reserve holds it.');
  const changes = w.changes;
  await w.shift.tick();
  assert.equal(w.changes, changes, 'the same reason is not written again');
  w.add({ id: 'late', until: 5500 });
  w.time = 6000;
  await w.shift.tick();
  assert.equal(w.get('held').status, 'missed');
  assert.equal(w.get('held').detail, 'The quota reserve holds it.');
  assert.match(w.get('late').detail, /time ran out while the computer slept/);
  assert.equal(w.stopped.length, 1);
  assert.deepEqual([...w.stopped[0]].sort(), [
    ['held', 'missed'],
    ['late', 'missed'],
  ]);
});

test('what was done, deleted or taken by the factory since is cancelled without a worktree, and is no failure to tell', async () => {
  const w = world({ gone: () => 'Done or deleted since it was handed over.' });
  w.add({});
  await w.shift.tick();
  assert.deepEqual([w.get().status, w.get().detail], ['cancelled', 'Done or deleted since it was handed over.']);
  assert.deepEqual([w.starts, w.stopped], [[], []]);
});

test('a start that is refused or throws fails the item, and the throw goes to the log only', async () => {
  const w = world({
    start: async (item) => {
      if (item.id === 'refused') return { error: 'No worktree.' };
      throw new Error('boom');
    },
  });
  w.add({ id: 'refused' }, { id: 'thrown', batchId: 'b2' });
  await w.shift.tick();
  assert.deepEqual([w.get('refused').status, w.get('refused').detail], ['failed', 'No worktree.']);
  assert.deepEqual([w.get('thrown').status, w.get('thrown').detail], ['failed', 'Axiboard could not start it (see the log).']);
  assert.equal(w.errors[0][1].message, 'boom');
  assert.equal(w.stopped[0].length, 2);
});

const overCases = [
  ['commits on its branch: a branch to review', { commits: 2, limitReached: false }, 'review', ''],
  ['no commit: failed, not an empty branch to review', { commits: 0, limitReached: false }, 'failed', 'It stopped with no commit on its branch: open its session.'],
  ['git cannot say: kept for review', { commits: null, limitReached: false }, 'review', ''],
  ['a limit that cut it: the work may be partial', { commits: 1, limitReached: true }, 'review', 'The usage limit was reached: the work may be partial.'],
];
for (const [name, outcome, status, detail] of overCases) {
  test(`a session that ended with ${name}`, async () => {
    const w = world();
    w.add({});
    await w.shift.tick();
    w.outcomes = outcome;
    w.states['s-n1'] = 'ended';
    w.time += 1000;
    await w.shift.tick();
    assert.deepEqual([w.get().status, w.get().detail, w.get().endedAt], [status, detail, w.time]);
  });
}

test('an idle session counts as over only after it had the time to begin, and one that waits says so', async () => {
  const w = world();
  w.add({});
  await w.shift.tick();
  w.states['s-n1'] = 'idle';
  w.time += MINUTE;
  await w.shift.tick();
  assert.equal(w.get().status, 'running');
  w.states['s-n1'] = 'awaiting'; // it goes on by itself
  w.time += 60 * MINUTE;
  await w.shift.tick();
  assert.deepEqual([w.get().status, w.get().detail], ['running', '']);
  w.states['s-n1'] = 'waiting';
  await w.shift.tick();
  assert.equal(w.get().detail, 'Waits for you in its session.');
  const changes = w.changes;
  await w.shift.tick();
  assert.equal(w.changes, changes);
  w.states['s-n1'] = 'idle';
  w.time += MINUTE;
  await w.shift.tick();
  assert.deepEqual([w.get().status, w.get().detail], ['review', '']);
});

test('a running item with no session, or no start time, is a start that a closed app cut short or an old row', async () => {
  const w = world();
  w.add({ status: 'running' }, { id: 'old', status: 'running', sessionId: 's-old' });
  w.states['s-old'] = 'idle';
  w.time = 10 * MINUTE;
  await w.shift.tick();
  assert.deepEqual([w.get().status, w.get().detail], ['failed', 'Axiboard was closed while it started.']);
  assert.equal(w.get('old').status, 'review');
});

test('only what has not started can be changed or taken back, and an end before the start is refused', async () => {
  const w = world();
  w.add({ startAt: 6000, until: 9000, detail: 'held' });
  assert.equal(w.shift.change('n1', { startAt: 9000 }), 'The end must be after the start.');
  assert.equal(w.shift.change('n1', { startAt: 7000 }), null);
  assert.deepEqual([w.get().startAt, w.get().detail], [7000, '']);
  w.time = 7000;
  await w.shift.tick();
  for (const id of ['n1', 'nobody']) {
    assert.equal(w.shift.change(id, { startAt: 1 }), 'It has started already, or it is gone.');
    assert.equal(w.shift.cancel(id), 'It has started already, or it is gone.');
  }
  w.add({ id: 'two', batchId: 'b2', startAt: 8000 });
  assert.equal(w.shift.cancel('two'), null);
  assert.deepEqual([w.get('two').status, w.get('two').endedAt], ['cancelled', 7000]);
});

const whileHeld = [
  ['cancelled', (w) => w.shift.cancel('n1'), 'cancelled'],
  ['given to another agent', (w) => w.shift.change('n1', { profileId: 'p2' }), 'queued'],
  ['moved to later', (w) => w.shift.change('n1', { startAt: 8000 }), 'queued'],
  ['ended before now', (w) => w.shift.change('n1', { until: 4000 }), 'queued'],
  ['deleted with its project', (w) => w.store.change('n1', { status: 'cancelled' }), 'cancelled'],
];
for (const [name, act, status] of whileHeld) {
  test(`an item ${name} while the quota is read is not started as it was judged`, async () => {
    const read = gate();
    const w = world({ held: () => read.promise });
    w.add({});
    const look = w.shift.tick();
    await new Promise(setImmediate);
    act(w);
    read.open(null);
    await look;
    assert.deepEqual([w.starts, w.get().status], [[], status]);
  });
}

test('a look that is still going is not doubled', async () => {
  const read = gate();
  let asked = 0;
  const w = world({
    held: () => {
      asked++;
      return read.promise;
    },
  });
  w.add({});
  const first = w.shift.tick();
  await w.shift.tick();
  read.open(null);
  await first;
  assert.deepEqual([asked, w.starts], [1, ['n1']]);
});

test('an item cancelled while an earlier one is started is not then said to be missed', async () => {
  const made = gate();
  const w = world({ start: () => made.promise });
  w.add({ id: 'first' }, { id: 'second', batchId: 'b2', until: 6000 }, { id: 'third', batchId: 'b3', startAt: 2000 });
  const look = w.shift.tick();
  await new Promise(setImmediate);
  w.shift.cancel('second');
  w.shift.change('third', { startAt: 20_000, until: 30_000 });
  w.time = 7000;
  made.open({ sessionId: 's-first', branch: 'night/first' });
  await look;
  assert.deepEqual([w.get('second').status, w.get('third').status], ['cancelled', 'queued']);
  assert.deepEqual(w.stopped, []);
});

test('a session that changes id while another item is looked at is followed under its new one', async () => {
  const read = gate();
  const w = world({ outcome: () => read.promise, sessionState: (id) => ({ 's-a': 'ended', 's-new': 'working' })[id] ?? 'ended' });
  w.add({ id: 'a', status: 'running', sessionId: 's-a', startedAt: 1 }, { id: 'b', status: 'running', sessionId: 's-old', startedAt: 1 }, { id: 'c', status: 'running', sessionId: 's-c', startedAt: 1 });
  const look = w.shift.tick();
  w.shift.rekey('s-old', 's-new');
  read.open({ commits: 1, limitReached: false });
  await look;
  assert.deepEqual([w.get('a').status, w.get('b').status, w.get('b').sessionId, w.get('c').status], ['review', 'running', 's-new', 'review']);
});

test('a running item whose row goes during a look is left alone', async () => {
  const read = gate();
  const db = unattendedDatabase();
  const store = new NightStore(db);
  const w = world({ store, outcome: () => read.promise, sessionState: () => 'ended' });
  w.shift.add([nightItem({ id: 'a', status: 'running', sessionId: 's-a' }), nightItem({ id: 'b', status: 'running', sessionId: 's-b' })]);
  const look = w.shift.tick();
  db.prepare('DELETE FROM agent_night_items WHERE id = ?').run('b');
  read.open({ commits: 1, limitReached: false });
  await look;
  assert.deepEqual(
    store.list().map((item) => item.id),
    ['a'],
  );
});

test('a failed item whose row goes before the user is told is not told', async () => {
  const db = unattendedDatabase();
  const store = new NightStore(db);
  const w = world({
    store,
    start: async (item) => {
      if (item.id === 'b') db.prepare('DELETE FROM agent_night_items WHERE id = ?').run('a');
      return { error: `no ${item.id}` };
    },
  });
  w.shift.add([nightItem({ id: 'a' }), nightItem({ id: 'b', batchId: 'b2' })]);
  await w.shift.tick();
  assert.deepEqual(w.stopped, [[['b', 'failed']]]);
});

test('a change cannot put the start or the end more than eight days ahead', () => {
  const w = world();
  w.add({ startAt: 6000, until: 9000 });
  const farthest = w.time + 8 * 24 * 60 * MINUTE;
  for (const change of [{ until: farthest + 1 }, { startAt: farthest + 1, until: farthest + 2 }]) assert.equal(w.shift.change('n1', change), 'Choose a time within 8 days.');
  assert.equal(w.shift.change('n1', { until: farthest }), null);
});

test('a start cut short by closing the app names the worktree it had made', async () => {
  const held = gate();
  const w = world({
    start: async (item, made) => {
      made({ path: '/work/wt', branch: 'night/x' });
      return held.promise;
    },
  });
  w.add({});
  const looking = w.shift.tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([w.get().branch, w.get().detail], ['night/x', 'Starting… Its worktree is /work/wt.']);
  // The app starts again over the same queue, with the first look never over.
  const again = new NightShift({ store: w.store, sessionState: () => 'working', outcome: async () => w.outcomes, now: () => w.time, changed: () => {}, stopped: () => {}, held: async () => null, gone: () => null, start: async () => ({ error: 'no' }), log: { error() {} } });
  await again.tick();
  assert.deepEqual([w.get().status, w.get().detail], ['failed', 'Axiboard was closed while it started. Its worktree is /work/wt.']);
  held.open({ error: 'gone' });
  await looking;
});
