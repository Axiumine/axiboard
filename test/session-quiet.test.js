// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When a session at work counts as quiet, what the windows hear of it and when the user is told (session-quiet.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { LOOK_EVERY_MS, watchSessionQuiet } = require(srcPaths.file('session-quiet'));

const MINUTE = 60_000;
const START = 1_000_000_000;

function world(t, { settings = {} } = {}) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: START });
  const h = { settings: { isOn: true, alertAfter: 30, ...settings }, sessions: new Map(), signs: {}, reads: [], events: [], alerts: [], takenBack: [], warned: [], rows: {} };
  let sink;
  watchSessionQuiet(
    (added) => {
      sink = added;
    },
    {
      sessions: () => h.sessions,
      row: (id) => (id in h.rows ? h.rows[id] : { sessionId: id }),
      signsOf: (row, since) => {
        h.reads.push(row.sessionId);
        const signs = h.signs[row.sessionId];
        if (signs instanceof Error) throw signs;
        return { lastAt: since, command: null, ...signs };
      },
      settings: () => h.settings,
      emit: (...event) => h.events.push(event),
      alert: (id, words) => h.alerts.push([id, words.body, words.plain]),
      takeBack: (id) => h.takenBack.push(id),
      log: { warn: (line) => h.warned.push(line) },
    },
  );
  h.hear = (channel, ...args) => sink(channel, args);
  h.open = (id, more = {}) => {
    const session = { ...more };
    h.sessions.set(id, session);
    return session;
  };
  h.busy = (id, on, key = '_cliBusy') => {
    h.sessions.get(id)[key] = on;
    h.hear(key === '_cliBusy' ? 'cli-busy-state' : 'cli-subagent-state', id, on);
  };
  h.pass = (minutes) => {
    for (let i = 0; i < minutes; i++) t.mock.timers.tick(LOOK_EVERY_MS);
  };
  return h;
}

test('a session at work that writes nothing is shown after 5 minutes and told of once, after 30', (t) => {
  const h = world(t);
  const session = h.open('a');
  h.busy('a', true);
  h.pass(4);
  assert.deepEqual([h.reads, h.events], [[], []], 'a short turn is not looked into');
  h.pass(1);
  const quiet = { workingSince: START, since: START };
  assert.deepEqual(h.events, [['session-quiet', 'a', quiet]]);
  assert.deepEqual(session._quiet, quiet);
  h.pass(24);
  assert.deepEqual(h.alerts, []);
  h.pass(31);
  assert.deepEqual(h.alerts, [['a', 'Working, but quiet for 30m', 'Working, but quiet for 30m']]);
  assert.equal(h.events.length, 1, 'the same silence is said once');
});

test('it moves again: the mark and the alert go, and the turn is not told of twice', (t) => {
  const h = world(t);
  const session = h.open('a');
  h.busy('a', true);
  h.pass(30);
  h.signs.a = { lastAt: START + 30 * MINUTE };
  h.pass(1);
  assert.deepEqual(h.events.at(-1), ['session-quiet', 'a', null]);
  assert.deepEqual([session._quiet, h.takenBack], [undefined, ['a']]);
  h.pass(40);
  assert.deepEqual(h.events.at(-1), ['session-quiet', 'a', { workingSince: START, since: START + 30 * MINUTE }]);
  assert.equal(h.alerts.length, 1);
  // The next turn may be told of again.
  h.busy('a', false);
  assert.deepEqual(h.events.at(-1), ['session-quiet', 'a', null]);
  h.pass(1);
  h.signs.a = {};
  h.busy('a', true);
  h.pass(30);
  assert.equal(h.alerts.length, 2);
});

test('a command that does not end counts even while something else is written', (t) => {
  const h = world(t);
  h.open('a');
  h.busy('a', true);
  h.pass(3);
  h.signs.a = { lastAt: START + 40 * MINUTE, command: { command: 'npm test', since: START + MINUTE, ofSubagent: true } };
  h.pass(2);
  assert.deepEqual(h.events, [], 'it runs since 4 minutes');
  h.pass(1);
  assert.deepEqual(h.events, [['session-quiet', 'a', { workingSince: START, since: START + MINUTE, command: 'npm test' }]]);
  h.pass(25);
  assert.deepEqual(h.alerts, [['a', 'Still running after 30m: npm test', 'A command is still running after 30m']]);
});

test('a CLI idle for a moment between two steps is in the same turn', (t) => {
  const h = world(t);
  h.open('a');
  h.busy('a', true);
  h.pass(2);
  h.busy('a', false);
  t.mock.timers.tick(1000);
  h.busy('a', true);
  h.pass(3);
  assert.equal(h.events[0][2].workingSince, START);
});

test('a session that waits for the user, that is idle, ended or a terminal is not quiet', (t) => {
  const h = world(t);
  for (const [id, more] of Object.entries({ asks: { _needsAttention: true }, titled: { _titleAttention: true }, ended: { exited: true }, shell: { isPlainTerminal: true }, new: {} })) {
    h.open(id, more);
    h.busy(id, true);
  }
  h.rows.new = null; // not in the lists yet
  h.open('idle');
  h.pass(40);
  assert.deepEqual([h.events, h.alerts, h.reads], [[], [], []]);
  const ended = h.open('a');
  h.busy('a', true);
  h.pass(6);
  ended.exited = true;
  h.hear('process-exited', 'a', 0);
  assert.deepEqual(
    h.events.map(([, , quiet]) => !!quiet),
    [true, false],
  );
  h.hear('something-else', 'a');
});

test('the subagents alone keep a turn; one that hangs keeps it after they stop counting', (t) => {
  const h = world(t);
  h.open('a', { realSessionId: 'real' });
  h.sessions.get('a')._cliBusy = true;
  h.hear('cli-busy-state', 'real', true);
  h.sessions.get('a')._subagentsBusy = true;
  h.sessions.get('a')._cliBusy = false;
  h.hear('cli-busy-state', 'real', false);
  h.signs.real = { command: { command: 'sleep 9999', since: START, ofSubagent: true } };
  h.pass(29);
  assert.equal(h.alerts.length, 0);
  h.sessions.get('a')._subagentsBusy = false;
  h.hear('cli-subagent-state', 'real', false);
  assert.deepEqual(h.events.at(-1), ['session-quiet', 'real', null], 'not for so long yet: the turn looks over');
  h.sessions.get('a')._subagentsBusy = true;
  h.hear('cli-subagent-state', 'real', true);
  h.pass(1);
  assert.equal(h.alerts.length, 1);
  h.sessions.get('a')._subagentsBusy = false;
  h.hear('cli-subagent-state', 'real', false);
  h.pass(5);
  assert.deepEqual(h.events.at(-1)[2], { workingSince: START, since: START, command: 'sleep 9999' });
  // The main agent's own command cannot be open while it is idle.
  h.signs.real = { command: { command: 'sleep 9999', since: START, ofSubagent: false } };
  h.pass(1);
  const { length } = h.reads;
  h.pass(5);
  assert.deepEqual([h.events.at(-1)[2], h.reads.length], [null, length], 'a turn that is over is not looked into');
});

test('off, nothing is read or shown; with 0 minutes it is shown and nobody is told', (t) => {
  const h = world(t, { settings: { isOn: false } });
  h.open('a');
  h.busy('a', true);
  h.pass(40);
  assert.deepEqual([h.reads, h.events, h.alerts], [[], [], []]);
  h.settings = { isOn: true, alertAfter: 0 };
  h.pass(1);
  assert.deepEqual([h.events.length, h.alerts.length], [1, 0]);
  h.settings = { isOn: false, alertAfter: 0 };
  h.pass(1);
  assert.deepEqual(h.events.at(-1), ['session-quiet', 'a', null]);
});

test('what slept with the computer is late only from when it woke', (t) => {
  const h = world(t);
  h.open('a');
  h.busy('a', true);
  h.pass(6);
  t.mock.timers.setTime(START + 600 * MINUTE);
  h.pass(29);
  assert.equal(h.alerts.length, 0);
  h.pass(3);
  assert.equal(h.alerts.length, 1);
});

test('a session that cannot be read stops no other', (t) => {
  const h = world(t);
  h.open('bad');
  h.open('good');
  h.signs.bad = new Error('no such table');
  h.busy('bad', true);
  h.busy('good', true);
  h.pass(5);
  assert.deepEqual(
    h.events.map(([, id]) => id),
    ['good'],
  );
  assert.match(h.warned[0], /session=bad not read: no such table/);
});

test('who wants to be told sooner sees it sooner', (t) => {
  const h = world(t, { settings: { alertAfter: 2 } });
  h.open('a');
  h.busy('a', true);
  h.pass(1);
  assert.deepEqual(h.events, []);
  h.pass(1);
  assert.deepEqual([h.events.length, h.alerts], [1, [['a', 'Working, but quiet for 2m', 'Working, but quiet for 2m']]]);
});

test('since when a session works is known when its turn began in sight, and not of one found at work', (t) => {
  const h = world(t);
  const seen = h.open('seen');
  h.busy('seen', true);
  assert.equal(seen._workingSince, START);
  h.pass(1);
  h.busy('seen', false);
  assert.equal('_workingSince' in seen, false);
  t.mock.timers.tick(1000);
  h.busy('seen', true);
  assert.equal(seen._workingSince, START, 'between two steps it is the same turn');
  // Its terminal ran before the app started, and it was at work already.
  const found = h.open('found', { adopted: true });
  h.busy('found', true);
  assert.equal('_workingSince' in found, false);
  h.busy('found', false);
  h.pass(5);
  h.busy('found', true);
  assert.equal(found._workingSince, Date.now(), 'its next turn begins in sight');
});
