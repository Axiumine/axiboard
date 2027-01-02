// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When the context of the open sessions is read and what is said of it
// (context-usage.ts): on a change, a turn's end and a first output, not more
// than once in a while, and never with the switch off.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { GAP_MS, watchContextUsage } = require(srcPaths.file('context-usage'));

const settle = () => new Promise((resolve) => setImmediate(resolve));

function world(t, { on = true } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const h = {
    settings: on ? {} : { showContextUsage: false },
    sessions: new Map(),
    rows: new Map(),
    reads: [],
    events: [],
    logged: [],
    answer: { tokens: 10, window: null },
    // What a read waits for before it answers.
    hold: /** @type {Promise<void> | null} */ (null),
  };
  h.open = (id, more = {}) => {
    const session = { ...more };
    h.sessions.set(id, session);
    h.rows.set(id, { sessionId: id, fileMtime: '1' });
    return session;
  };
  let sink;
  watchContextUsage(
    (added) => {
      sink = added;
    },
    () => ({
      activeSessions: h.sessions,
      getCachedSession: (id) => h.rows.get(id),
      getSetting: () => h.settings,
      transcripts: {
        contextUsage: async (row) => {
          h.reads.push(row.sessionId);
          await h.hold;
          if (h.answer instanceof Error) throw h.answer;
          return h.answer;
        },
      },
      emit: (...event) => h.events.push(event),
      log: { debug: (line) => h.logged.push(line) },
    }),
  );
  h.hear = async (channel, ...args) => {
    sink(channel, args);
    await settle();
  };
  h.pass = async (ms) => {
    t.mock.timers.tick(ms);
    await settle();
  };
  return h;
}

test('the first output of a session reads it, later chunks do not; a terminal is never read', async (t) => {
  const h = world(t);
  const session = h.open('a');
  h.open('sh', { isPlainTerminal: true });
  await h.hear('terminal-data', 'a', 'x');
  await h.hear('terminal-data', 'a', 'y');
  await h.hear('terminal-data', 'sh', 'x');
  await h.hear('terminal-data', 'gone', 'x');
  await h.hear('cli-busy-state', 'sh', false);
  assert.deepEqual(h.reads, ['a']);
  assert.deepEqual(h.events, [['session-context', 'a', { tokens: 10, window: null }]]);
  assert.deepEqual(session._context, { tokens: 10, window: null });
});

test('with no setting kept yet, as at a first start, it is on and nothing fails', async (t) => {
  const h = world(t);
  h.settings = null;
  h.open('a');
  await h.hear('projects-changed', 'sessions');
  assert.deepEqual(h.reads, ['a']);
});

test('a transcript that changed is read, one that did not is left alone', async (t) => {
  const h = world(t);
  h.open('a');
  h.open('ended', { exited: true });
  h.sessions.set('new', {}); // not indexed yet
  await h.hear('projects-changed', 'sessions');
  await h.pass(GAP_MS);
  await h.hear('projects-changed', 'sessions');
  assert.deepEqual(h.reads, ['a']);
  h.rows.get('a').fileMtime = '2';
  await h.hear('projects-changed', 'sessions');
  assert.deepEqual(h.reads, ['a', 'a']);
  // The same value again is not told again.
  assert.equal(h.events.length, 1);
});

test('reads of one session are spaced out, and what is asked meanwhile is one read', async (t) => {
  const h = world(t);
  h.open('a');
  await h.hear('cli-busy-state', 'a', true);
  assert.deepEqual(h.reads, []);
  await h.hear('cli-busy-state', 'a', false);
  h.answer = { tokens: 20, window: 100 };
  await h.hear('cli-busy-state', 'a', false);
  await h.hear('cli-busy-state', 'a', false);
  assert.deepEqual(h.reads, ['a']);
  await h.pass(GAP_MS);
  assert.deepEqual(h.reads, ['a', 'a']);
  assert.deepEqual(h.events.at(-1), ['session-context', 'a', { tokens: 20, window: 100 }]);
});

test('a session that changed its id is read and told under the new one', async (t) => {
  const h = world(t);
  const session = h.open('tmp');
  await h.hear('cli-busy-state', 'tmp', false);
  await h.hear('cli-busy-state', 'tmp', false); // waits for the gap
  session.realSessionId = 'real';
  h.rows.set('real', { sessionId: 'real' });
  await h.pass(GAP_MS);
  assert.deepEqual(h.reads, ['tmp', 'real']);
  h.sessions.set('forked', h.open('old'));
  h.rows.set('forked', { sessionId: 'forked' });
  await h.hear('session-forked', 'old', 'forked');
  await h.hear('session-detected', 'x', 'unknown');
  assert.equal(h.reads.at(-1), 'forked');
});

test('a session that changed its id while it was read is told under the new one only', async (t) => {
  const h = world(t);
  const session = h.open('old');
  let release;
  h.hold = new Promise((resolve) => {
    release = resolve;
  });
  await h.hear('cli-busy-state', 'old', false);
  session.realSessionId = 'new';
  h.sessions.delete('old');
  h.sessions.set('new', session);
  h.rows.set('new', { sessionId: 'new' });
  release();
  await h.pass(0);
  assert.deepEqual(h.events, []);
  await h.pass(GAP_MS);
  assert.deepEqual(h.reads, ['old', 'new']);
  assert.deepEqual(h.events, [['session-context', 'new', { tokens: 10, window: null }]]);
});

test('a value that is no longer known is taken back, and a failed read keeps the old one', async (t) => {
  const h = world(t);
  const session = h.open('a');
  await h.hear('cli-busy-state', 'a', false);
  h.answer = new Error('gone');
  await h.pass(GAP_MS);
  await h.hear('cli-busy-state', 'a', false);
  assert.deepEqual(session._context, { tokens: 10, window: null });
  assert.match(h.logged[0], /session=a not read: gone/);
  h.answer = null; // compacted
  await h.pass(GAP_MS);
  await h.hear('cli-busy-state', 'a', false);
  assert.equal(session._context, undefined);
  assert.deepEqual(h.events.at(-1), ['session-context', 'a', null]);
});

test('a read that ends after its session did says nothing', async (t) => {
  const h = world(t);
  const session = h.open('a');
  const heard = h.hear('cli-busy-state', 'a', false);
  session.exited = true;
  await heard;
  assert.deepEqual(h.events, []);
  // Nor is one that waited for the gap read once it has ended.
  session.exited = false;
  await h.hear('cli-busy-state', 'a', false);
  session.exited = true;
  await h.pass(GAP_MS);
  assert.deepEqual(h.reads, ['a']);
});

test('switched off: nothing is read; switched off later: the values go; on again: they come back', async (t) => {
  const h = world(t, { on: false });
  const session = h.open('a');
  for (const event of [['terminal-data', 'a', 'x'], ['projects-changed'], ['cli-busy-state', 'a', false]]) await h.hear(...event);
  assert.deepEqual(h.reads, []);

  h.settings = {};
  await h.hear('global-settings-changed', { changed: ['appTheme'] });
  await h.hear('global-settings-changed', {});
  assert.deepEqual(h.reads, []);
  await h.hear('global-settings-changed', { changed: ['showContextUsage'] });
  assert.deepEqual(h.reads, ['a']);
  await h.hear('cli-busy-state', 'a', false); // waits for the gap

  h.settings = { showContextUsage: false };
  await h.hear('global-settings-changed', { changed: ['showContextUsage'] });
  await h.pass(GAP_MS);
  assert.deepEqual(h.reads, ['a']);
  assert.equal(session._context, undefined);
  assert.deepEqual(h.events.at(-1), ['session-context', 'a', null]);
});
