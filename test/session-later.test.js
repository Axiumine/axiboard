// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions set aside until a date, as the database keeps them (src/main/session-later.ts), and when one comes back (src/main/app/session-later-wiring.ts).
const { test, afterEach, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { fakeIpc } = require('../testing/fake-ipc');
const { memoryDatabase } = require('../testing/memory-sqlite');
const paths = require('../testing/paths');

const { SessionLater } = require(paths.file('src/main/session-later'));
const { wireSessionsLater, LOOK_EVERY_MS } = require(paths.file('src/main/app/session-later-wiring'));

const HOUR = 3_600_000;
const START = Date.UTC(2027, 0, 4, 9);
const inHours = (hours) => new Date(START + hours * HOUR).toISOString();

beforeEach(() => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: START });
});
afterEach(() => {
  mock.timers.reset();
});

function rig({ database = memoryDatabase(), settings = {}, live = {}, meta = {}, rows = ['a', 'b'] } = {}) {
  const ipc = fakeIpc();
  const sinks = [];
  const h = { database, settings, changes: 0, opened: [], returned: [] };
  wireSessionsLater(
    {
      addSink: (sink) => {
        sinks.push(sink);
      },
      ipcMain: ipc.ipcMain,
      store: { database },
      settings: () => settings,
      emit: (channel) => {
        if (channel === 'sessions-later-changed') h.changes += 1;
      },
      sessions: { live: (id) => live[id], row: (id) => (rows.includes(id) ? { sessionId: id } : null), meta: (id) => meta[id] },
    },
    {
      opened: (id) => {
        h.opened.push(id);
      },
      returned: (id, words) => {
        h.returned.push([id, words.body, words.plain]);
      },
    },
  );
  h.say = (channel, ...args) => {
    for (const sink of sinks) sink(channel, args);
  };
  h.set = (id, until, note = '') => ipc.invoke('set-session-later', id, until && { until, note });
  h.invoke = ipc.invoke;
  h.aside = async () => (await ipc.invoke('get-sessions-later')).bySession;
  return h;
}

test('a session is set aside with its date and reason; what was said of it is read, and it comes back when the user says so', async () => {
  const h = rig();
  assert.deepEqual(await h.set('a', '2027-01-05T10:00:00+01:00', `  after\n the  release ${'x'.repeat(300)}`), { ok: true });
  const { a } = await h.aside();
  assert.deepEqual([a.until, a.note.slice(0, 19), a.note.length], ['2027-01-05T09:00:00.000Z', 'after the release x', 200]);
  assert.deepEqual([h.opened, h.changes], [['a'], 1]);
  await h.set('a', inHours(1));
  assert.deepEqual(await h.aside(), { a: { until: inHours(1), note: '' } }, 'another date takes the place of the first');
  assert.deepEqual(await h.set('a', null), { ok: true });
  assert.deepEqual([await h.aside(), h.changes, h.returned], [{}, 3, []]);
  await h.set('a', null);
  assert.equal(h.changes, 3, 'it was back already');
});

test('a date that is none or is past is refused, and so is a session with no id', async () => {
  const h = rig();
  for (const until of ['soon', inHours(0), inHours(-1), 5]) assert.deepEqual(await h.set('a', until), { error: 'Pick a time in the future.' });
  assert.deepEqual(await h.invoke('set-session-later', 'a', 'tomorrow'), { error: 'Pick a time in the future.' });
  for (const id of ['', null]) assert.deepEqual(await h.set(id, inHours(1)), { error: 'No session.' });
  await h.invoke('set-session-later', 'a', { until: inHours(1) });
  assert.deepEqual([await h.aside(), h.changes], [{ a: { until: inHours(1), note: '' } }, 1], 'the reason may be left out');
});

test('at its date a session is back and the user is told, once, with the reason', async () => {
  const h = rig();
  await h.set('a', inHours(1), 'after the release');
  await h.set('b', inHours(2));
  mock.timers.tick(HOUR - LOOK_EVERY_MS);
  assert.deepEqual([Object.keys(await h.aside()), h.returned], [['a', 'b'], []]);
  mock.timers.tick(LOOK_EVERY_MS);
  assert.deepEqual([Object.keys(await h.aside()), h.returned], [['b'], [['a', 'Back from Later: after the release', 'Back from Later']]]);
  mock.timers.tick(2 * HOUR);
  assert.deepEqual([await h.aside(), h.returned.length, h.returned[1], h.changes], [{}, 2, ['b', 'Back from Later', 'Back from Later'], 4]);
});

test('a date that came while the app was closed counts at the next start', async () => {
  const before = rig();
  await before.set('a', inHours(1));
  mock.timers.reset();
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: START + 5 * HOUR });
  const h = rig({ database: before.database });
  assert.deepEqual([await h.aside(), h.returned], [{}, []], 'the lists have it at once');
  mock.timers.tick(LOOK_EVERY_MS);
  assert.deepEqual(
    h.returned.map(([id]) => id),
    ['a'],
  );
});

test('one that was archived, or that no list has any more, comes back in silence; one that runs with no transcript yet is told of', async () => {
  const h = rig({ meta: { a: { archived: 1 } }, live: { new: {} } });
  for (const id of ['a', 'gone', 'new']) await h.set(id, inHours(1));
  mock.timers.tick(HOUR);
  assert.deepEqual([await h.aside(), h.returned.map(([id]) => id)], [{}, ['new']]);
});

test('a question or a change to review brings it back sooner, and says it by itself; the end of a turn does not', async () => {
  const h = rig();
  await h.set('a', inHours(1));
  await h.set('b', inHours(1));
  h.say('cli-busy-state', 'a', true);
  h.say('cli-busy-state', 'a', false);
  h.say('terminal-notification', 'a', 'Done', 'idle');
  h.say('terminal-notification', null, 'Which?', 'attention');
  h.say('terminal-notification', 'nobody', 'Which?', 'attention');
  assert.deepEqual([Object.keys(await h.aside()), h.changes], [['a', 'b'], 2]);
  h.say('terminal-notification', 'a', 'Which one?', 'attention');
  h.say('mcp-open-diff', 'b', 'd1', {});
  assert.deepEqual([await h.aside(), h.changes, h.returned], [{}, 4, []]);
});

test('a question it already asked does not bring it back, the next one does', async () => {
  const h = rig({ live: { a: { _titleAttention: true }, b: { _needsAttention: true } } });
  await h.set('a', inHours(1));
  await h.set('b', inHours(1));
  h.say('terminal-notification', 'a', 'Which one?', 'attention');
  h.say('terminal-notification', 'b', 'Allow?', 'attention');
  assert.deepEqual(Object.keys(await h.aside()), ['a', 'b']);
  h.say('cli-busy-state', 'a', true);
  h.say('terminal-notification', 'a', 'And now?', 'attention');
  assert.deepEqual(Object.keys(await h.aside()), ['b']);
});

test('a session that takes another id stays aside under it', async () => {
  const h = rig({ rows: ['a2', 'a3'] });
  await h.set('a', inHours(1), 'why');
  h.say('session-detected', 'a', 'a2');
  assert.deepEqual([await h.aside(), h.changes], [{ a2: { until: inHours(1), note: 'why' } }, 2]);
  h.say('session-forked', 'a2', 'a3');
  h.say('session-forked', 'x', 'y');
  assert.deepEqual([Object.keys(await h.aside()), h.changes], [['a3'], 3]);
  mock.timers.tick(HOUR);
  assert.deepEqual(
    h.returned.map(([id]) => id),
    ['a3'],
  );
});

test('with the switch in Features off the lists have every session, and nothing is said', async () => {
  const h = rig();
  await h.set('a', inHours(1));
  await h.set('b', inHours(3));
  h.settings.sessionLater = false;
  h.say('global-settings-changed');
  h.say('global-settings-changed');
  assert.deepEqual([await h.invoke('get-sessions-later'), h.changes], [{ isOn: false, bySession: {} }, 3], 'the windows hear once');
  mock.timers.tick(2 * HOUR);
  delete h.settings.sessionLater;
  h.say('global-settings-changed');
  assert.deepEqual([await h.invoke('get-sessions-later'), h.returned], [{ isOn: true, bySession: { b: { until: inHours(3), note: '' } } }, []]);
});

test('a project that is deleted takes what was set aside with it', () => {
  const store = new SessionLater(memoryDatabase());
  for (const id of ['a', 'b', 'c']) store.put(id, { until: inHours(1), note: '' }, false);
  store.forget(['a', 'b', 'never']);
  assert.deepEqual(Object.keys(store.all(inHours(0))), ['c']);
});
