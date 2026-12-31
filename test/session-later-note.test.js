// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reason a session was set aside with, told to it when it comes back by itself (app/session-later-wiring.ts): at its
// date or at a question, never when the user takes it out.
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { fakeIpc } = require('../testing/fake-ipc');
const { memoryDatabase } = require('../testing/memory-sqlite');
const paths = require('../testing/paths');

const { wireSessionsLater, LOOK_EVERY_MS } = require(paths.file('src/main/app/session-later-wiring'));
const { qualityHooks } = require(paths.file('src/main/agents/quality/hooks'));

const START = Date.UTC(2027, 0, 4, 9);
const HOUR = 3_600_000;

function rig(t) {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: START });
  t.after(() => mock.timers.reset());
  const notes = [];
  t.mock.method(qualityHooks, 'backFromLater', (id, note) => notes.push([id, note]));
  const ipc = fakeIpc();
  let say = () => {};
  const returned = [];
  wireSessionsLater(
    {
      addSink: (sink) => (say = sink),
      ipcMain: ipc.ipcMain,
      store: { database: memoryDatabase() },
      settings: () => ({}),
      emit: () => {},
      sessions: { live: () => undefined, row: () => ({}), meta: () => undefined },
    },
    { opened: () => {}, returned: (id) => returned.push(id) },
  );
  const set = (value) => ipc.invoke('set-session-later', 'a', value);
  set({ until: new Date(START + HOUR).toISOString(), note: 'after the release' });
  return { notes, returned, set, ask: () => say('terminal-notification', ['a', '', 'attention']) };
}

test('at its date the session gets its reason back', (t) => {
  const h = rig(t);
  mock.timers.tick(HOUR);
  assert.deepEqual([h.notes, h.returned], [[['a', 'after the release']], ['a']]);
});

test('a question brings it back with its reason', (t) => {
  const h = rig(t);
  h.ask();
  h.ask();
  assert.deepEqual([h.notes, h.returned], [[['a', 'after the release']], []]);
});

test('a question that comes after the date and before the next look keeps the reason, and tells once', (t) => {
  const h = rig(t);
  mock.timers.setTime(START + HOUR + 1000);
  h.ask();
  mock.timers.tick(LOOK_EVERY_MS);
  assert.deepEqual([h.notes, h.returned], [[['a', 'after the release']], []]);
});

test('one the user takes out gets no note', (t) => {
  const h = rig(t);
  h.set(null);
  mock.timers.tick(HOUR);
  assert.deepEqual([h.notes, h.returned], [[], []]);
});
