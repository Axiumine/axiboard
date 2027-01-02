// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who awaits what (session-awaiting.ts), and how the tools say it: the calls and the rows of wait_until together, the
// waits in a circle, a restart, and what the other sessions get of it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { world, settle, START, TICK_MS } = require('./helpers/session-awaiting-world');

const MINUTE = 60_000;
const awaits = (h, id, sessionIds, more = {}) => h.call(id, 'wait_for_sessions', { sessionIds, timeoutSeconds: 570, ...more });
const told = (h, id) => h.heard.filter(([channel, of]) => channel === 'session-awaiting' && of === id).map(([, , awaiting]) => awaiting);

async function working(h, ...ids) {
  for (const id of ids) {
    h.open(id);
    await h.busy(id, true);
  }
}

test('what a session awaits is known while it still works, which hides it, and is told under its id', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b', 'c');
  h.title('b', 'Fix the cart');
  awaits(h, 'a', ['b', 'c']);
  await settle();
  const value = {
    since: START,
    until: START + 570_000,
    for: [
      { kind: 'session', sessionId: 'b', title: 'Fix the cart' },
      { kind: 'session', sessionId: 'c' },
    ],
  };
  assert.deepEqual(told(h, 'a'), [value]);
  assert.deepEqual(h.wiring.host.liveState('a').awaiting, value, 'and in the snapshot of the sessions');
  assert.equal(h.stateNow('a'), 'working');
  await h.busy('a', false);
  assert.equal(h.stateNow('a'), 'awaiting');
  assert.deepEqual((await h.row('a')).awaiting, { for: '2 sessions', until: new Date(START + 570_000).toISOString() }, 'without the names, which who asks may not know');
  assert.equal((await h.row('b')).awaiting, undefined);
  assert.equal(told(h, 'a').length, 1, 'nothing new is not told again');
});

test('a listed session says what its CLI still runs, without the names and not while it works', async (t) => {
  const h = world(t);
  await working(h, 'a');
  h.sessions.get('a')._background = { count: 2, since: Date.now() - 12 * MINUTE, titles: ['npm run dev'] };
  assert.equal((await h.row('a')).background, undefined);
  await h.busy('a', false);
  const { background, awaiting } = await h.row('a');
  assert.deepEqual([background, awaiting], ['2 background tasks running · 12m', undefined]);
});

test('the rows of wait_until and the calls are one wait: the first beginning, the last end', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b');
  const at = START + 90 * MINUTE;
  h.waits.add('a', null, { spec: { kind: 'time', at }, lasts: 91 * MINUTE });
  await h.pass(MINUTE);
  h.waits.add('a', null, { spec: { kind: 'ci', folder: '/repo', pullRequest: 204 }, lasts: 10 * MINUTE });
  h.waits.add('a', null, { spec: { kind: 'session', sessionId: 'b' }, lasts: 10 * MINUTE });
  awaits(h, 'a', ['b']);
  await h.busy('a', false);
  const { since, until, for: things } = h.sessions.get('a')._awaiting;
  assert.deepEqual([since, until], [START, START + 91 * MINUTE]);
  assert.deepEqual(things, [
    { kind: 'session', sessionId: 'b' },
    { kind: 'time', at },
    { kind: 'ci', checks: 'pull request #204' },
  ]);
  h.waits.add('b', null, { spec: { kind: 'file', path: '/repo/out/report.json', stamp: '' }, lasts: MINUTE });
  assert.deepEqual(h.sessions.get('b')._awaiting.for, [{ kind: 'file', name: 'report.json' }], 'only the name of the file');
});

test('"Continue at the reset" is the user\'s: the session awaits nothing', async (t) => {
  const h = world(t);
  await working(h, 'a');
  h.waits.add('a', null, { spec: { kind: 'continue', at: START + MINUTE }, lasts: MINUTE });
  await h.busy('a', false);
  assert.equal(h.stateNow('a'), 'idle');
});

test('one of those it waits for asks the user: it is said, and the wait goes on', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b');
  awaits(h, 'a', ['b'], { until: 'exited' });
  await h.busy('a', false);
  h.sessions.get('b')._needsAttention = true;
  h.emit('terminal-notification', 'b', 'May I?', 'attention');
  await settle();
  assert.deepEqual(h.sessions.get('a')._awaiting.for, [{ kind: 'session', sessionId: 'b', asks: true }]);
  assert.equal((await h.row('a')).awaiting.for, '1 session, which needs you');
});

test('a wait that ends with its time says who awaits something else, and what for', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b', 'c');
  awaits(h, 'a', ['b']);
  await h.busy('a', false);
  const third = awaits(h, 'c', ['a', 'b'], { timeoutSeconds: 60 });
  await h.pass(MINUTE);
  assert.deepEqual(third.answer.value, { done: [], pending: ['a', 'b'], timedOut: true, awaiting: [{ sessionId: 'a', for: '1 session', until: new Date(START + 570_000).toISOString() }] });
});

test('waiting again for what is still pending is one wait, for two minutes', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b', 'c');
  awaits(h, 'a', ['b', 'c'], { timeoutSeconds: 60 });
  await h.pass(2 * MINUTE);
  awaits(h, 'a', ['c'], { timeoutSeconds: 60 });
  await settle();
  assert.equal(h.sessions.get('a')._awaiting.since, START, 'a part of the same sessions');
  await h.pass(MINUTE);
  awaits(h, 'a', ['b'], { timeoutSeconds: 60 });
  await settle();
  assert.equal(h.sessions.get('a')._awaiting.since, START + 3 * MINUTE, 'another session is another wait');
  await h.pass(4 * MINUTE);
  awaits(h, 'a', ['b'], { timeoutSeconds: 60 });
  await settle();
  assert.equal(h.sessions.get('a')._awaiting.since, START + 7 * MINUTE, 'and so is one that comes long after');
});

test('two that wait for each other do not hold each other: both calls end at once, and say why', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b');
  const ofA = awaits(h, 'a', ['b']);
  await h.busy('a', false);
  const ofB = awaits(h, 'b', ['a']);
  await settle();
  const note = 'It was waiting for a session that waits for it in turn: neither would have gone on.';
  assert.deepEqual(ofB.answer.value.done, [{ sessionId: 'a', state: 'idle', note }], 'also while the turn of one goes on');
  assert.equal(ofA.answer, undefined, 'b goes on now');
  assert.equal(h.stateNow('a'), 'awaiting');
  await h.busy('b', false);
  await ofA.over;
  assert.deepEqual(ofA.answer.value.done, [{ sessionId: 'b', state: 'idle' }]);
  assert.deepEqual(
    h.said.filter(([id]) => id === 'a'),
    [],
    'nothing was said of it meanwhile',
  );
});

test('a circle through wait_until is opened at the next look by the first of them, and one of its sessions that also waits for a time breaks it', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b', 'c');
  h.waits.add('a', null, { spec: { kind: 'session', sessionId: 'b' }, lasts: 60 * MINUTE });
  h.waits.add('b', null, { spec: { kind: 'session', sessionId: 'c' }, lasts: 60 * MINUTE });
  h.waits.add('c', null, { spec: { kind: 'session', sessionId: 'a' }, lasts: 60 * MINUTE });
  const late = h.waits.add('c', null, { spec: { kind: 'time', at: START + 30 * MINUTE }, lasts: 31 * MINUTE });
  for (const id of ['a', 'b', 'c']) await h.busy(id, false);
  await h.pass(3 * MINUTE);
  for (const id of ['a', 'b', 'c']) assert.equal(h.stateNow(id), 'awaiting', 'c goes on at its time');
  assert.equal(h.waits.list().length, 4);
  h.waits.cancel(late.wait.id);
  for (const id of ['a', 'b', 'c']) assert.equal(h.stateNow(id), 'idle');
  await h.pass(TICK_MS);
  assert.deepEqual(
    h.waits.list().map(({ sessionId }) => sessionId),
    ['b', 'c'],
    'a is woken, and goes on',
  );
  assert.deepEqual([h.stateNow('b'), h.stateNow('c')], ['awaiting', 'awaiting'], 'as now one of them moves');
});

test('a session in a circle that asks the user, or whose subagents work, is not stuck', async (t) => {
  for (const moves of [{ _needsAttention: true }, { _subagentsBusy: true }]) {
    const h = world(t);
    await working(h, 'a', 'b');
    h.waits.add('a', null, { spec: { kind: 'session', sessionId: 'b' }, lasts: 60 * MINUTE });
    await h.busy('a', false);
    Object.assign(h.sessions.get('b'), moves);
    h.waits.add('b', null, { spec: { kind: 'session', sessionId: 'a' }, lasts: 60 * MINUTE });
    await h.busy('b', false);
    assert.equal(h.stateNow('a'), 'awaiting');
  }
});

test('a message reaches a session that awaits as it reaches one that is idle', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b');
  awaits(h, 'a', ['b']);
  await h.busy('a', false);
  h.wiring.delivery.enqueue('a', 'axiboard: message 0001 from lead. Run the read_messages tool.');
  await h.pass(3000);
  assert.deepEqual(
    h.typed.map(([, data]) => data),
    ['axiboard: message 0001 from lead. Run the read_messages tool.', '\r'],
  );
  await h.busy('a', true);
  assert.equal(h.stateNow('a'), 'working');
  await h.busy('a', false);
  assert.equal(h.stateNow('a'), 'awaiting', 'its wait is still open');
});

test('the connection of the CLI that closes takes its wait away', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b');
  const connection = new AbortController();
  const call = h.call('a', 'wait_for_sessions', { sessionIds: ['b'], timeoutSeconds: 570 }, connection.signal);
  await h.busy('a', false);
  connection.abort();
  await call.over;
  await h.pass(MINUTE);
  assert.equal(h.stateNow('a'), 'idle');
  assert.equal(told(h, 'a').at(-1), null);
});

test('a session that ends awaits nothing at once, and nothing is said of its turn', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b');
  awaits(h, 'a', ['b']);
  await h.busy('a', false);
  h.sessions.get('a').exited = true;
  h.emit('process-exited', 'a', 0);
  assert.equal(h.stateNow('a'), 'exited');
  assert.equal(told(h, 'a').at(-1), null);
  await h.pass(MINUTE);
  assert.deepEqual(
    h.said.filter(([id]) => id === 'a'),
    [],
  );
});

test('a session that is gone while its end settles leaves nothing to say', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b');
  const call = awaits(h, 'a', ['b']);
  await h.busy('a', false);
  await h.busy('b', false);
  await call.over;
  const before = told(h, 'a').length;
  h.sessions.delete('a');
  await h.pass(MINUTE);
  assert.equal(told(h, 'a').length, before);
});

test('a session that gets another id while it waits, or while it is waited for, is followed', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b');
  h.waits.add('a', null, { spec: { kind: 'session', sessionId: 'b' }, lasts: 60 * MINUTE });
  const call = awaits(h, 'a', ['b']);
  await h.busy('a', false);
  for (const [from, to] of [
    ['a', 'a2'],
    ['b', 'b2'],
  ]) {
    h.sessions.get(from).realSessionId = to;
    h.emit('session-detected', from, to);
  }
  assert.deepEqual(h.sessions.get('a')._awaiting.for, [{ kind: 'session', sessionId: 'b2' }]);
  assert.equal(h.stateNow('a2'), 'awaiting');
  h.sessions.get('b')._cliBusy = false;
  h.emit('cli-busy-state', 'b2', false);
  await call.over;
  assert.deepEqual(call.answer.value.done, [{ sessionId: 'b2', state: 'idle' }]);
});

test('after a restart who has a row still awaits, and who had only a call has a moment to go on, then is finished', async (t) => {
  const first = world(t);
  first.wiring.awaitings.restore();
  await working(first, 'row', 'call', 'gone', 'b');
  first.waits.add('row', null, { spec: { kind: 'session', sessionId: 'b' }, lasts: 60 * MINUTE });
  awaits(first, 'call', ['b']);
  awaits(first, 'gone', ['b']);
  for (const id of ['row', 'call', 'gone']) await first.busy(id, false);
  const { settings, db } = first;
  assert.deepEqual(Object.keys(settings.get('sessionsAwaiting')), ['row', 'call', 'gone']);

  const h = world(t, { settings, db, now: START + 5 * MINUTE });
  h.open('b');
  h.open('row', { _cliBusy: false });
  h.open('call', { _cliBusy: false });
  h.emit('cli-busy-state', 'b', true); // before the sessions are all picked up
  h.wiring.awaitings.restore();
  assert.deepEqual([h.stateNow('row'), h.stateNow('call')], ['awaiting', 'awaiting']);
  await h.pass(MINUTE);
  assert.deepEqual([h.stateNow('row'), h.stateNow('call')], ['awaiting', 'idle']);
  assert.deepEqual(
    h.said.map(([id, kind]) => [id, kind]),
    [['call', 'finished']],
  );
  assert.deepEqual(Object.keys(settings.get('sessionsAwaiting')), ['row']);
});

test('what the settings hold is not trusted, and nothing is kept before they are read', async (t) => {
  const settings = new Map([['sessionsAwaiting', { a: 'soon', b: { since: 1, until: 2, for: 'x' } }]]);
  const h = world(t, { settings });
  await working(h, 'a', 'b');
  awaits(h, 'a', ['b']);
  await settle();
  assert.equal(settings.get('sessionsAwaiting').a, 'soon');
  h.sessions.get('b')._cliBusy = false;
  h.wiring.awaitings.restore();
  assert.deepEqual(Object.keys(settings.get('sessionsAwaiting')), ['a']);
  const empty = world(t, { settings: new Map([['sessionsAwaiting', 'nothing']]) });
  empty.wiring.awaitings.restore();
  assert.deepEqual(empty.settings.get('sessionsAwaiting'), {});
});

test('a call of a session that is not there, and plain terminals, are left alone', async (t) => {
  const h = world(t);
  h.open('shell', { isPlainTerminal: true });
  h.open('b');
  const end = h.wiring.awaitings.begin('nobody', ['b'], 60);
  end();
  assert.deepEqual(told(h, 'nobody'), []);
  assert.equal(h.sessions.get('shell')._awaiting, undefined);
});
