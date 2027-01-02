// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The waits of sessions (agents/wait-until.ts and wait-conditions.ts): each condition, the limits, the time limit, a
// restart of the app, and what changes while a look goes on.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { unattendedDatabase } = require('./helpers/unattended-db');

const src = (name) => require(paths.file(`src/main/agents/${name}`));
const { Waits, MOST_WAITS, MOST_WAITS_PER_SESSION, TICK_MS } = src('wait-until.ts');
const { describeWait, waitNews } = src('wait-conditions.ts');

const HOUR = 60 * 60_000;
const at = new Date(2026, 4, 3, 14, 5).getTime();

test('each wait is said in words', () => {
  assert.equal(describeWait({ kind: 'time', at }), 'until May 3, 14:05');
  assert.equal(describeWait({ kind: 'continue', at }), 'continues at May 3, 14:05, when the usage limit resets');
  assert.equal(describeWait({ kind: 'session', sessionId: 's2' }), 'for session s2 to finish');
  assert.equal(describeWait({ kind: 'ci', folder: '/w', branch: 'fix' }), 'for the checks of branch fix');
  assert.equal(describeWait({ kind: 'ci', folder: '/w', pullRequest: 12 }), 'for the checks of pull request #12');
  assert.equal(describeWait({ kind: 'ci', folder: '/w' }), 'for the checks of branch ');
  assert.equal(describeWait({ kind: 'file', path: '/w/out.log', stamp: '' }), 'for /w/out.log to change');
});

const ci = { kind: 'ci', folder: '/w', branch: 'fix' };
const news = (spec, probes, age = 0, now = at) => waitNews(spec, probes, { createdAt: now - age, now });
const state = (value) => ({ sessionState: () => value });
const checks = (value) => ({ checks: async () => value });

const conditions = [
  ['a time to come says nothing', { kind: 'time', at: at + 1 }, {}, 0, null],
  ['a time that came says the clock', { kind: 'time', at }, {}, 0, 'It is May 3, 14:05.'],
  ['a continue waits for the reset', { kind: 'continue', at }, {}, 0, 'It is May 3, 14:05.'],
  ['a session at work says nothing', { kind: 'session', sessionId: 's2' }, state('working'), HOUR, null],
  ['a session that awaits something itself has not finished', { kind: 'session', sessionId: 's2' }, state('awaiting'), HOUR, null],
  ['a session that ended', { kind: 'session', sessionId: 's2' }, state('ended'), 0, 'Session s2 has ended.'],
  ['a session that waits for the user', { kind: 'session', sessionId: 's2' }, state('waiting'), 0, 'Session s2 waits for the user.'],
  ['an idle session not yet begun says nothing', { kind: 'session', sessionId: 's2' }, state('idle'), 59_000, null],
  ['an idle session has finished its turn', { kind: 'session', sessionId: 's2' }, state('idle'), 60_000, 'Session s2 has finished its turn.'],
  ['checks that passed', ci, checks('success'), 0, 'The checks of branch fix passed.'],
  ['checks that failed', ci, checks('failure'), 0, 'The checks of branch fix failed.'],
  ['checks that run say nothing', ci, checks('pending'), HOUR, null],
  ['checks that cannot be read say nothing', ci, checks('unknown'), HOUR, null],
  ['checks not yet registered say nothing', ci, checks('none'), 4 * 60_000, null],
  ['no checks after five minutes', ci, checks('none'), 5 * 60_000, 'There are no checks on branch fix.'],
  ['a file as it was says nothing', { kind: 'file', path: '/w/a', stamp: '1:2' }, { stampOf: () => '1:2' }, 0, null],
  ['a file that changed', { kind: 'file', path: '/w/a', stamp: '' }, { stampOf: () => '3:4' }, 0, '/w/a has changed.'],
];
for (const [name, spec, probes, age, said] of conditions) test(name, async () => assert.equal(await news(spec, probes, age), said));

function world(db = unattendedDatabase()) {
  const w = { db, time: 1_000_000, woken: [], errors: [], changes: 0, state: 'working', check: async () => 'pending' };
  let ids = 0;
  w.wake = (wait, said) => {
    w.woken.push([wait.sessionId, said, wait.expiresAt]);
  };
  w.waits = new Waits({
    db,
    probes: { sessionState: (id) => (typeof w.state === 'function' ? w.state(id) : w.state), checks: (folder, spec) => w.check(folder, spec), stampOf: () => '' },
    wake: (wait, said) => w.wake(wait, said),
    changed: () => w.changes++,
    now: () => w.time,
    newId: () => `w${ids++}`,
    log: { error: (...args) => w.errors.push(args) },
  });
  w.add = (session = 's1', spec = { kind: 'time', at: w.time + HOUR }, lasts = 2 * HOUR) => w.waits.add(session, 'shop', { spec, lasts });
  return w;
}

test('a wait that is due wakes its session once and is removed', async () => {
  const w = world();
  w.add('s1', { kind: 'time', at: w.time + 10 });
  await w.waits.tick();
  assert.deepEqual(w.woken, []);
  w.time += 10;
  await w.waits.tick();
  await w.waits.tick();
  assert.equal(w.woken.length, 1);
  assert.deepEqual(w.waits.list(), []);
});

test('at the time limit the session is told what it was still waiting for', async () => {
  const w = world();
  w.add('s1', ci, HOUR);
  w.time += HOUR - 1;
  await w.waits.tick();
  assert.deepEqual(w.woken, []);
  w.time += 1;
  await w.waits.tick();
  assert.equal(w.woken[0][1], 'The time limit is reached; you were waiting for the checks of branch fix.');
});

test('the waits are kept in the database, so that a restart of the app keeps them', async () => {
  const before = world();
  before.add('s1', { kind: 'time', at: before.time + 10 });
  const after = world(before.db);
  assert.deepEqual(
    after.waits.list().map((wait) => [wait.sessionId, wait.projectId, wait.spec.kind]),
    [['s1', 'shop', 'time']],
  );
  after.time += 10;
  await after.waits.tick();
  assert.equal(after.woken.length, 1);
});

test('a session waits for a few things and all sessions for a bounded number', () => {
  const w = world();
  for (let i = 0; i < MOST_WAITS_PER_SESSION; i++) assert.ok(w.add('s1').wait);
  assert.deepEqual(w.add('s1'), { error: 'This session already waits for 3 things.' });
  for (let i = MOST_WAITS_PER_SESSION; i < MOST_WAITS; i++) assert.ok(w.add(`other${i}`).wait);
  assert.deepEqual(w.add('one-more'), { error: 'Too many sessions wait already (30).' });
});

test('a newer continue takes the place of the older, even when no other wait fits', () => {
  const w = world();
  const continued = (session, when) => w.add(session, { kind: 'continue', at: when });
  w.add('s1');
  continued('s2', 1);
  continued('s1', 1);
  continued('s1', 2);
  assert.deepEqual(
    w.waits.list().map((wait) => [wait.sessionId, wait.spec.kind, wait.spec.at === 2]),
    [
      ['s1', 'time', false],
      ['s2', 'continue', false],
      ['s1', 'continue', true],
    ],
  );
  for (let i = w.waits.list().length; i < MOST_WAITS; i++) w.add(`other${i}`);
  assert.ok(continued('s1', 3).wait);
  assert.equal(w.waits.list().length, MOST_WAITS);
  assert.equal(continued('new', 4).error, 'Too many sessions wait already (30).');
});

test('a cancelled wait says nothing, and cancelling it twice is not true', () => {
  const w = world();
  const { wait } = w.add();
  const changes = w.changes;
  assert.equal(w.waits.cancel(wait.id), true);
  assert.equal(w.waits.cancel(wait.id), false);
  assert.equal(w.changes, changes + 1);
});

test('a continue is dropped once the session works again by hand, not in the first minute', async () => {
  const w = world();
  w.add('s1', { kind: 'continue', at: w.time + HOUR });
  w.time += TICK_MS * 2 - 1;
  await w.waits.tick();
  assert.equal(w.waits.list().length, 1);
  w.time += 1;
  await w.waits.tick();
  assert.deepEqual([w.waits.list(), w.woken], [[], []]);
});

test('the id a session is given follows for who waits and for who is waited for', async () => {
  const w = world();
  w.add('temp', { kind: 'session', sessionId: 'other-temp' });
  w.add('s9', ci);
  w.waits.rekey('temp', 'real');
  w.waits.rekey('other-temp', 'other-real');
  const [first, second] = w.waits.list();
  assert.deepEqual([first.sessionId, first.spec.sessionId], ['real', 'other-real']);
  assert.deepEqual([second.sessionId, second.spec.branch], ['s9', 'fix']);
  w.state = (id) => (id === 'other-real' ? 'ended' : 'working');
  await w.waits.tick();
  assert.deepEqual(
    w.woken.map(([session, said]) => [session, said]),
    [['real', 'Session other-real has ended.']],
  );
});

test('a session that changes id while the checks are read is told under the new one', async () => {
  const w = world();
  let open;
  w.check = () => new Promise((resolve) => (open = resolve));
  w.add('temp', ci);
  w.add('waiter', { kind: 'session', sessionId: 'gone-old' });
  w.state = (id) => (id === 'new' ? 'working' : 'ended');
  const look = w.waits.tick();
  w.waits.rekey('temp', 'real');
  w.waits.rekey('gone-old', 'new');
  open('success');
  await look;
  assert.deepEqual(
    w.woken.map(([session]) => session),
    ['real'],
  );
  assert.equal(w.waits.list()[0].spec.sessionId, 'new');
});

test('a wait cancelled while it is read, or before its turn, says nothing', async () => {
  const w = world();
  let open;
  w.check = () => new Promise((resolve) => (open = resolve));
  const first = w.add('s1', ci).wait;
  const second = w.add('s2', { kind: 'time', at: w.time }).wait;
  const look = w.waits.tick();
  w.waits.cancel(first.id);
  w.waits.cancel(second.id);
  open('success');
  await look;
  assert.deepEqual(w.woken, []);
});

test('a look that is still going is not doubled', async () => {
  const w = world();
  let reads = 0;
  let open;
  w.check = () => {
    reads++;
    return new Promise((resolve) => (open = resolve));
  };
  w.add('s1', ci);
  const look = w.waits.tick();
  await w.waits.tick();
  open('success');
  await look;
  assert.deepEqual([reads, w.woken.length], [1, 1]);
});

test('a reading that always fails is logged and still ends at the time limit', async () => {
  const w = world();
  w.check = () => Promise.reject(new Error('offline'));
  w.add('s1', ci, HOUR);
  await w.waits.tick();
  assert.equal(w.waits.list().length, 1);
  assert.match(w.errors[0][0], /w0 could not be looked at/);
  w.time += HOUR;
  await w.waits.tick();
  assert.match(w.woken[0][1], /^The time limit is reached/);
});

test('a wake that fails is logged and does not stop the other waits', async () => {
  const w = world();
  const told = [];
  w.wake = async (wait) => {
    told.push(wait.sessionId);
    if (wait.sessionId === 's1') throw new Error('no window');
  };
  w.add('s1', { kind: 'time', at: w.time });
  w.add('s2', { kind: 'time', at: w.time });
  await w.waits.tick();
  assert.deepEqual(told, ['s1', 's2']);
  assert.equal(w.errors[0][1].message, 'no window');
});
