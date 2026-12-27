// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// open-terminal for a window that only wants to show a session that runs (`reattachOnly`, the Sessions tab after a
// restart): it reattaches one that is open and never starts one that is not. The handler is registered as main does and
// run as written; every dependency it reaches before that answer is a stand-in.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { register } = require(srcPaths.file('src/main/app/open-terminal.ts'));

function load(open = []) {
  const handlers = {};
  const reattached = [];
  const activeSessions = new Map(open.map((id) => [id, { id }]));
  register(
    {
      handle: (name, fn) => {
        handlers[name] = fn;
      },
    },
    () => ({
      withoutWindowLaunch: (_event, options) => options,
      mainWindow: {},
      sessionsReady: null,
      shouldBlockArchivedSession: () => false,
      getMeta: () => null,
      activeSessions,
      reattachSession: (...args) => {
        reattached.push(args);
        return { ok: true, reattached: true };
      },
    }),
  );
  return { open: (...args) => handlers['open-terminal'](...args), reattached, activeSessions };
}

test('a session that is open is reattached to the window that asks', async () => {
  const { open, reattached, activeSessions } = load(['a']);
  const sender = {};
  assert.deepEqual(await open({ sender }, 'a', '/p', false, { reattachOnly: true }), { ok: true, reattached: true });
  assert.deepEqual(reattached, [['a', activeSessions.get('a'), sender]]);
});

test('a session that is not open is not started: it is answered as not running, and nothing is opened', async () => {
  const { open, reattached, activeSessions } = load(['other']);
  for (const type of [undefined, 'terminal']) {
    assert.deepEqual(await open(null, 'gone', '/p', false, { reattachOnly: true, ...(type ? { type } : {}) }), { ok: false, error: 'not running' }, String(type));
  }
  assert.deepEqual(reattached, []);
  assert.deepEqual([...activeSessions.keys()], ['other']);
});

test('a call with no reattachOnly still reattaches an open session, from a remote call too', async () => {
  const { open, reattached } = load(['a']);
  await open(null, 'a', '/p', false, {});
  assert.equal(reattached.length, 1);
  assert.equal(reattached[0][2], null);
});
