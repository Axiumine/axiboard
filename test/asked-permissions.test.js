// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// asked-permissions.ts: what a session asks a permission for, and the key typed for the answer, once and only for the call that was seen.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AskedPermissions, registerAskedPermissions } = require(srcPaths.file('asked-permissions'));

const CALL = { callId: 'c1', tool: 'Bash', text: 'npm test' };
const pendingOf = (id, command = 'npm test') => [{ id, name: 'Bash', input: { command } }];

function world() {
  const w = { live: { s: { _needsAttention: true, runtime: 'claude' } }, rows: { s: { sessionId: 's' } }, pending: pendingOf('c1'), typed: [], takes: true, quotes: true, reads: 0, waits: 0 };
  w.permissions = new AskedPermissions({
    sessions: { live: (id) => w.live[id], row: (id) => w.rows[id] },
    transcripts: {
      pendingCalls: async () => {
        w.reads += 1;
        if (w.pending instanceof Error) throw w.pending;
        return w.pending;
      },
    },
    type: (id, key) => {
      if (w.takes) w.typed.push([id, key]);
      return w.takes;
    },
    mayQuote: () => w.quotes,
    wait: async () => {
      w.waits += 1;
      w.onWait?.();
    },
  });
  w.asks = (words = 'approve Bash: npm test') => w.permissions.hear('terminal-notification', ['s', words, 'attention']);
  return w;
}

test('it is told while it waits, and answered with the first choice or with Escape', async () => {
  for (const [yes, key] of [
    [true, '1'],
    [false, '\u001b'],
  ]) {
    const w = world();
    w.asks();
    assert.deepEqual(await w.permissions.of('s'), CALL);
    assert.deepEqual(await w.permissions.answer('s', 'c1', yes), { ok: true });
    assert.deepEqual(w.typed, [['s', key]]);
    assert.equal(await w.permissions.of('s'), null);
    assert.match((await w.permissions.answer('s', 'c1', yes)).error, /does not ask this any more/);
    assert.equal(w.typed.length, 1);
  }
});

test('no key is typed for another request than the one that was seen', async () => {
  const w = world();
  w.asks();
  w.pending = pendingOf('c2');
  assert.match((await w.permissions.answer('s', 'c1', true)).error, /does not ask this/);
  assert.deepEqual(w.typed, []);
});

test('a terminal that does not take the key leaves the request open', async () => {
  const w = world();
  w.asks();
  w.takes = false;
  assert.match((await w.permissions.answer('s', 'c1', true)).error, /did not take the answer/);
  w.takes = true;
  assert.deepEqual(await w.permissions.answer('s', 'c1', true), { ok: true });
});

test('a call that is written a little after the request is waited for, once', async () => {
  const w = world();
  w.pending = [];
  w.onWait = () => {
    if (w.waits === 2) w.pending = pendingOf('c1');
  };
  w.asks();
  assert.deepEqual(await w.permissions.of('s'), CALL);
  w.pending = [];
  assert.equal(await w.permissions.of('s'), null);
  const waits = w.waits;
  assert.equal(await w.permissions.of('s'), null);
  assert.equal(w.waits, waits);
  // Another request is looked for again.
  w.asks('approve Bash: ls');
  await w.permissions.of('s');
  assert.ok(w.waits > waits);
});

test('nothing is read for a session that asks no permission, is not Claude Code, has ended, or was answered', async () => {
  const none = async (change) => {
    const w = world();
    w.asks();
    change(w);
    assert.equal(await w.permissions.of('s'), null);
    assert.equal(w.reads, 0);
  };
  await none((w) => w.asks('answer: Red or blue?'));
  await none((w) => (w.live.s.runtime = 'codex'));
  await none((w) => (w.live.s.exited = true));
  await none((w) => (w.live.s._needsAttention = false));
  await none((w) => delete w.live.s);
  await none((w) => delete w.rows.s);
  await none((w) => (w.quotes = false));
  await none((w) => w.permissions.hear('terminal-notification', ['s', '', 'answered']));
  await none((w) => w.permissions.hear('cli-busy-state', ['s', true]));
  await none((w) => w.permissions.hear('process-exited', ['s']));
});

test('other events change nothing, and a transcript that cannot be read tells nothing', async () => {
  const w = world();
  w.asks();
  w.asks();
  w.permissions.hear('cli-busy-state', ['s', false]);
  w.permissions.hear('projects-changed', []);
  assert.deepEqual(await w.permissions.of('s'), CALL);
  w.pending = new Error('gone');
  assert.equal(await w.permissions.of('s'), null);
});

test('it may be answered in the terminal while the transcript is read', async () => {
  const w = world();
  w.asks();
  const asked = w.permissions.answer('s', 'c1', true);
  w.live.s._needsAttention = false;
  assert.match((await asked).error, /does not ask this/);
  assert.deepEqual(w.typed, []);
});

test('the handlers take only what they expect', async () => {
  const handlers = {};
  registerAskedPermissions({ handle: (channel, fn) => (handlers[channel] = fn) }, { of: async (id) => `of ${id}`, answer: async (...args) => args });
  assert.equal(await handlers['get-asked-permission'](null, 's'), 'of s');
  assert.equal(await handlers['get-asked-permission'](null, 3), null);
  assert.deepEqual(await handlers['answer-permission'](null, 's', 'c1', true), ['s', 'c1', true]);
  for (const args of [
    [3, 'c1', true],
    ['s', 3, true],
    ['s', 'c1', 'yes'],
  ])
    assert.match((await handlers['answer-permission'](null, ...args)).error, /does not ask/);
});

test('a request answered from outside is not told again, and a session with no program of its own is Claude Code', async () => {
  const w = world();
  delete w.live.s.runtime;
  w.asks();
  assert.deepEqual(await w.permissions.answer('s', 'c1', false), { ok: true });
  assert.equal(await w.permissions.of('s'), null);
});

test('a call that is not in the transcript yet is looked for again after a moment', async () => {
  let reads = 0;
  const permissions = new AskedPermissions({
    sessions: { live: () => ({ _needsAttention: true }), row: () => ({}) },
    transcripts: { pendingCalls: async () => (++reads === 1 ? [] : pendingOf('c1')) },
    type: () => true,
    mayQuote: () => true,
  });
  permissions.hear('terminal-notification', ['s', 'approve Bash: npm test', 'attention']);
  assert.deepEqual(await permissions.of('s'), CALL);
  assert.equal(reads, 2);
});
