// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions and terminals channels (ipc/sessions.ts, ipc/terminals.ts):
// the search, the previews, stopping, starring, pinning, renaming, reading a
// transcript, the notices, and the plain terminals a window restores.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sessionsRig } = require('./helpers/ipc-sessions-terminals-coverage-world');

test('search-session-ids only searches for a string query over a list of string ids', () => {
  const { rec } = sessionsRig();
  assert.deepEqual(rec.invoke('search-session-ids', 'q', ['a', 'b']), { ids: ['q', ['a', 'b']] });
  assert.deepEqual(rec.invoke('search-session-ids', 4, ['a']), []);
  assert.deepEqual(rec.invoke('search-session-ids', 'q', 'a'), []);
  assert.deepEqual(rec.invoke('search-session-ids', 'q', ['a', 2]), []);
});

test('search passes the type and the query, 50 results, and the title-only flag as a boolean', () => {
  const { rec } = sessionsRig();
  assert.deepEqual(rec.invoke('search', 'session', 'q', 1), { search: ['session', 'q', 50, true] });
  assert.deepEqual(rec.invoke('search', 'plan', 'q', undefined), { search: ['plan', 'q', 50, false] });
});

test('search-sessions searches the bodies of every session, or the message windows', async () => {
  const { rec } = sessionsRig();
  assert.deepEqual(rec.invoke('search-sessions', 5), []);
  assert.deepEqual(rec.invoke('search-sessions', 'q', { which: 'all' }), { body: 'q' });
  assert.deepEqual(await rec.invoke('search-sessions', 'q', { which: 'last', limit: 3 }), { windows: ['q', { which: 'last', limit: 3 }] });
  assert.deepEqual(await rec.invoke('search-sessions', 'q'), { windows: ['q', {}] });
  assert.deepEqual(await rec.invoke('search-sessions', 'q', null), { windows: ['q', {}] });
});

test('find-sessions gives the ids, or why there is none', async () => {
  const { rec } = sessionsRig();
  const handler = rec.handlers?.get?.('find-sessions');
  assert.equal(typeof handler, 'function');
  const plain = { matchCase: false, wholeWord: false, isRegex: false };
  assert.deepEqual(await handler({ sender: { id: 4 } }, 'q', { wholeWord: true }), { ids: ['q', { ...plain, wholeWord: true }, 4] });
  assert.deepEqual(await handler({}, 'q'), { ids: ['q', plain, undefined] }, 'a device has no window');
  assert.deepEqual(await handler(null, 'q'), { ids: ['q', plain, undefined] });
  assert.deepEqual(await handler({}, '(', { isRegex: true }), { error: 'Not a valid regular expression' });
  for (const odd of [5, '  ']) assert.deepEqual(await handler({}, odd), { ids: [] });
});

test('get-session-previews gives the last message of each session, cut at 300 characters', () => {
  const { rec } = sessionsRig();
  assert.deepEqual(rec.invoke('get-session-previews', ['s1', 's2']), { s1: 'raw-s1:300', s2: 'raw-s2:300' });
  assert.deepEqual(rec.invoke('get-session-previews', 's1'), {});
  assert.deepEqual(rec.invoke('get-session-previews', ['s1', 3]), {});
});

test('get-active-sessions waits for the sessions to be read, and lists those that did not exit', async () => {
  let release;
  const sessionsReady = new Promise((resolve) => {
    release = resolve;
  });
  const activeSessions = new Map([
    ['a', { pty: {} }],
    ['b', { exited: true, pty: {} }],
    ['c', { pty: {} }],
  ]);
  const { rec } = sessionsRig({ sessionsReady, activeSessions });
  const pending = rec.invoke('get-active-sessions');
  let settled = false;
  pending.then(() => {
    settled = true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false);
  release();
  assert.deepEqual(await pending, ['a', 'c']);
});

function liveSession(over = {}) {
  const killed = [];
  const session = { pty: { kill: () => killed.push('kill') }, ...over };
  return { session, killed };
}

test('stop-session marks the stop, kills the PTY, and refuses a session that is not running', () => {
  const { session, killed } = liveSession({ runtime: 'claude' });
  const { rec } = sessionsRig({
    activeSessions: new Map([
      ['s1', session],
      ['gone', { exited: true, pty: {} }],
    ]),
  });
  assert.deepEqual(rec.invoke('stop-session', 's1'), { ok: true });
  assert.equal(session.stopRequested, true);
  assert.deepEqual(killed, ['kill']);
  assert.deepEqual(rec.invoke('stop-session', 'gone'), { ok: false, error: 'not running' });
  assert.deepEqual(rec.invoke('stop-session', 'unknown'), { ok: false, error: 'not running' });
});

test('stop-session of an OpenCode session without a service to stop closes the terminal at once', () => {
  const { session, killed } = liveSession({ runtime: 'opencode' });
  const { rec } = sessionsRig({ activeSessions: new Map([['o', session]]), opencodeTools: { stop: () => null } });
  assert.deepEqual(rec.invoke('stop-session', 'o'), { ok: true });
  assert.deepEqual(killed, ['kill']);
});

test('stop-session of an OpenCode session stops its agent in the service first, then closes the terminal', async () => {
  const stops = [];
  const answers = {
    confirmed: { stopped: true, automations: ['a1'] },
    unconfirmed: { stopped: false, automations: ['a2'] },
    nothing: null,
  };
  for (const [name, expected] of [
    ['confirmed', { ok: true, automations: ['a1'] }],
    ['unconfirmed', { ok: false, error: 'not confirmed', unconfirmed: true, automations: ['a2'] }],
    ['nothing', { ok: true }],
  ]) {
    const { session, killed } = liveSession({ runtime: 'opencode' });
    const { rec } = sessionsRig({
      activeSessions: new Map([['o', session]]),
      opencodeTools: {
        stop: (id, s) => {
          stops.push([id, s === session]);
          return Promise.resolve(answers[name]);
        },
      },
    });
    assert.deepEqual(await rec.invoke('stop-session', 'o'), expected, name);
    assert.deepEqual(killed, ['kill'], name);
  }
  assert.deepEqual(stops, [
    ['o', true],
    ['o', true],
    ['o', true],
  ]);
});

test('stop-session does not close a terminal that exited while the service was stopping the agent', async () => {
  const { session, killed } = liveSession({ runtime: 'opencode' });
  const { rec } = sessionsRig({
    activeSessions: new Map([['o', session]]),
    opencodeTools: {
      stop: () =>
        Promise.resolve({ stopped: true }).then((agent) => {
          session.exited = true;
          return agent;
        }),
    },
  });
  assert.deepEqual(await rec.invoke('stop-session', 'o'), { ok: true, automations: undefined });
  assert.deepEqual(killed, []);
});

test('stop-session answers not confirmed, and logs, when the OpenCode service fails', async () => {
  const { session, killed } = liveSession({ runtime: 'opencode' });
  const failure = new Error('service down');
  const { rec, log } = sessionsRig({ activeSessions: new Map([['o', session]]), opencodeTools: { stop: () => Promise.reject(failure) } });
  assert.deepEqual(await rec.invoke('stop-session', 'o'), { ok: false, error: 'not confirmed', unconfirmed: true });
  assert.deepEqual(killed, ['kill']);
  assert.deepEqual(log, [['error', '[opencode] could not stop a session through its service', failure]]);
});

test('toggle-star, set-pinned-order, rename-session and archive-session tell the windows the sessions changed', () => {
  const { rec, log } = sessionsRig();
  assert.deepEqual(rec.invoke('toggle-star', 's1'), { starred: 's1' });
  assert.deepEqual(rec.invoke('set-pinned-order', ['s1', 's2']), { ok: true });
  assert.deepEqual(rec.invoke('archive-session', 's1', true), { archived: 1 });
  assert.deepEqual(rec.invoke('archive-session', 's1', 0), { archived: 0 });
  assert.deepEqual(log, [
    ['changed', 'sessions'],
    ['pinned', ['s1', 's2']],
    ['changed', 'sessions'],
    ['archived', 's1', 1],
    ['changed', 'sessions'],
    ['archived', 's1', 0],
    ['changed', 'sessions'],
  ]);
});

test('set-pinned-order refuses an order that is not a list of sessions', () => {
  const { rec, log } = sessionsRig();
  for (const order of ['s1', null, ['s1', 2]]) assert.deepEqual(rec.invoke('set-pinned-order', order), { error: 'The order is a list of sessions' });
  assert.deepEqual(log, []);
});

test('rename-session stores the name and gives the search the name before the summary', () => {
  const { rec, log } = sessionsRig();
  assert.deepEqual(rec.invoke('rename-session', 's1', 'Bugfix'), { name: 'Bugfix' });
  assert.deepEqual(rec.invoke('rename-session', 's2', ''), { name: null });
  assert.deepEqual(rec.invoke('rename-session', 'unknown', undefined), { name: null });
  assert.deepEqual(log, [
    ['name', 's1', 'Bugfix'],
    ['title', 's1', 'session', 'Bugfix Fix the bug'],
    ['changed', 'sessions'],
    ['name', 's2', null],
    ['title', 's2', 'session', ''],
    ['changed', 'sessions'],
    ['name', 'unknown', null],
    ['title', 'unknown', 'session', ''],
    ['changed', 'sessions'],
  ]);
});

test('read-session-jsonl, get-session-last-message, read-session-entries, -tail and -before answer for a session in the cache', async () => {
  const { rec } = sessionsRig();
  assert.deepEqual(await rec.invoke('read-session-jsonl', 's1'), { entries: [{ text: 'a' }, { text: 'b' }] });
  assert.deepEqual(await rec.invoke('get-session-last-message', 's1'), { text: 'a+b', truncated: true });
  assert.deepEqual(await rec.invoke('read-session-entries', 's1', 5), { entries: [{ text: 'claude' }, { side: 's1' }], cursor: 15, harness: 'claude' });
  assert.deepEqual(await rec.invoke('read-session-entries', 's2', null), { entries: [{ text: 'codex' }, { side: 's2' }], cursor: 10, harness: 'codex' });
  assert.deepEqual(await rec.invoke('read-session-tail', 's1', 1), { entries: [{ text: 'claude' }, { side: 's1' }], earlier: 0, before: 1, cursor: 10, asked: 1 });
  assert.deepEqual(await rec.invoke('read-session-before', 's1', 4, 6), { before: 1, asked: [4, 6] });
});

test('read-session-end gives a window the end of a session at once, and read-session-place where it starts', async () => {
  const { rec } = sessionsRig();
  const end = await rec.invoke('read-session-end', 's1', 2);
  assert.deepEqual(end, { entries: [{ text: 'claude' }, { text: 'last' }, { side: 's1' }], cursor: 10, messages: 1, asked: 2, shown: 2 }, 'what was asked aside is not of the conversation');
  assert.deepEqual(await rec.invoke('read-session-place', 's1', end.cursor, end.shown, end.messages), { before: 3, earlier: 2, asked: { cursor: 10, shown: 2, messages: 1 } });
});

test('the size a caller gives for its answer goes to the read, and the window gives none', async () => {
  const asked = [];
  const read =
    (kind) =>
    async (row, ...args) => {
      asked.push([kind, ...args]);
      return { entries: [] };
    };
  const { rec } = sessionsRig({ transcripts: { since: read('since'), tail: read('tail'), before: read('before') } });
  await rec.invoke('read-session-entries', 's1', undefined, 4096);
  await rec.invoke('read-session-tail', 's1', 500, 4096);
  await rec.invoke('read-session-before', 's1', 40, 10, 4096);
  await rec.invoke('read-session-tail', 's1', 500);
  assert.deepEqual(asked, [
    ['since', 0, 4096],
    ['tail', 500, 4096],
    ['before', 40, 10, 4096],
    ['tail', 500, undefined],
  ]);
});

test('the reading channels answer an error for a session that is not in the cache', async () => {
  const { rec } = sessionsRig();
  const missing = { error: 'Session not found in cache' };
  assert.deepEqual(await rec.invoke('read-session-jsonl', 'nope'), missing);
  assert.deepEqual(await rec.invoke('get-session-last-message', 'nope'), missing);
  assert.deepEqual(await rec.invoke('read-session-entries', 'nope', 0), missing);
  assert.deepEqual(await rec.invoke('read-session-tail', 'nope', 3), missing);
  assert.deepEqual(await rec.invoke('read-session-end', 'nope', 3), missing);
  assert.deepEqual(await rec.invoke('read-session-place', 'nope', 10, 3, 1), missing);
  assert.deepEqual(await rec.invoke('read-session-before', 'nope', 1, 3), missing);
});
