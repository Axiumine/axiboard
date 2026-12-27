// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions and terminals channels (ipc/sessions.ts, ipc/terminals.ts):
// the search, the previews, stopping, starring, pinning, renaming, reading a
// transcript, the notices, and the plain terminals a window restores.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { recorder } = require('../testing/ipc-recorder');
const { memoryDatabase } = require('../testing/memory-sqlite');

const load = (name) => require(srcPaths.file(name));
const { sessionLaunches } = load('app/session-launches');

function sessionsRig(over = {}) {
  const rec = recorder();
  const log = [];
  const rows = new Map([
    ['s1', { runtime: 'claude', summary: 'Fix the bug' }],
    ['s2', { runtime: 'codex' }],
    ['bad', { runtime: 'claude', summary: 'unreadable' }],
  ]);
  const ctx = {
    activeSessions: new Map(),
    dbModule: {
      searchSessionIds: (query, ids) => ({ ids: [query, ids] }),
      searchSessionBodyIds: (query) => ({ body: query }),
      getMessageWindows: (ids) => ids.map((sessionId) => ({ sessionId, raw: `raw-${sessionId}` })),
      database: memoryDatabase(),
    },
    frontSessionId: null,
    getCachedSession: (id) => rows.get(id),
    log: { error: (...args) => log.push(['error', ...args]) },
    mainWindow: null,
    messageSearch: { search: async (query, options) => ({ windows: [query, options] }) },
    messageWindows: {
      lastMessageText: (windows, max) => `${windows.parsed}:${max}`,
      parseMessageWindows: (row) => ({ parsed: row.raw }),
    },
    notifyRendererProjectsChanged: (scope) => log.push(['changed', scope]),
    opencodeTools: { stop: () => null },
    // The reads of a transcript, on the transcript worker: here they answer for the row they are asked about.
    transcripts: {
      entries: async (row) => {
        if (row.summary === 'unreadable') throw new Error('cannot read');
        return [{ text: 'a' }, { text: 'b' }];
      },
      lastAssistant: async (row) => {
        if (row.summary === 'unreadable') throw new Error('cannot read');
        return { text: 'a+b', truncated: true };
      },
      since: async (row, cursor) => {
        if (row.summary === 'unreadable') throw new Error('cannot read since');
        return { entries: [{ text: row.runtime }], cursor: cursor + 10, harness: row.runtime };
      },
      tail: async (row, count) => {
        if (row.summary === 'unreadable') throw new Error('cannot read since');
        return { entries: [{ text: row.runtime }], earlier: 0, before: 1, cursor: 10, asked: count };
      },
      before: async (row, before, count) => {
        if (row.summary === 'unreadable') throw new Error('cannot read since');
        return { before: 1, asked: [before, count] };
      },
    },
    searchByType: (type, query, { limit, titleOnly }) => ({ search: [type, query, limit, titleOnly] }),
    sideQuestions: (id) => [{ side: id }],
    sessionAlerts: { noticesChanged: (notices) => log.push(['alerts', notices]), refresh: () => log.push('refresh') },
    sessionLauncher: { launch: (spec, trusted) => ({ launched: spec, trusted }) },
    sessionNotices: { publish: (notices) => log.push(['publish', notices]) },
    sessionsReady: Promise.resolve(),
    sessionStates: (active) => ({ count: active.size }),
    setArchived: (id, value) => log.push(['archived', id, value]),
    setName: (id, name) => log.push(['name', id, name]),
    setPinnedOrder: (ids) => log.push(['pinned', ids]),
    STOP_NOT_CONFIRMED: 'not confirmed',
    toggleStar: (id) => ({ starred: id }),
    updateSearchTitle: (id, type, title) => log.push(['title', id, type, title]),
    ...over,
  };
  load('ipc/sessions').register(rec.ipcMain, ctx);
  return { rec, log, ctx };
}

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

test('get-session-previews gives the last message of each session, cut at 300 characters', () => {
  const { rec } = sessionsRig();
  assert.deepEqual(rec.invoke('get-session-previews', ['s1', 's2']), { s1: 'raw-s1:300', s2: 'raw-s2:300' });
  assert.deepEqual(rec.invoke('get-session-previews', 's1'), {});
  assert.deepEqual(rec.invoke('get-session-previews', ['s1', 3]), {});
});

test('get-active-sessions waits for the sessions to be read, and lists those that did not exit', async () => {
  let release;
  const sessionsReady = new Promise((resolve) => { release = resolve; });
  const activeSessions = new Map([['a', { pty: {} }], ['b', { exited: true, pty: {} }], ['c', { pty: {} }]]);
  const { rec } = sessionsRig({ sessionsReady, activeSessions });
  const pending = rec.invoke('get-active-sessions');
  let settled = false;
  pending.then(() => { settled = true; });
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
  const { rec } = sessionsRig({ activeSessions: new Map([['s1', session], ['gone', { exited: true, pty: {} }]]) });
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
      opencodeTools: { stop: (id, s) => { stops.push([id, s === session]); return Promise.resolve(answers[name]); } },
    });
    assert.deepEqual(await rec.invoke('stop-session', 'o'), expected, name);
    assert.deepEqual(killed, ['kill'], name);
  }
  assert.deepEqual(stops, [['o', true], ['o', true], ['o', true]]);
});

test('stop-session does not close a terminal that exited while the service was stopping the agent', async () => {
  const { session, killed } = liveSession({ runtime: 'opencode' });
  const { rec } = sessionsRig({
    activeSessions: new Map([['o', session]]),
    opencodeTools: { stop: () => Promise.resolve({ stopped: true }).then((agent) => { session.exited = true; return agent; }) },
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
    ['pinned', ['s1', 's2']], ['changed', 'sessions'],
    ['archived', 's1', 1], ['changed', 'sessions'],
    ['archived', 's1', 0], ['changed', 'sessions'],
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
    ['name', 's1', 'Bugfix'], ['title', 's1', 'session', 'Bugfix Fix the bug'], ['changed', 'sessions'],
    ['name', 's2', null], ['title', 's2', 'session', ''], ['changed', 'sessions'],
    ['name', 'unknown', null], ['title', 'unknown', 'session', ''], ['changed', 'sessions'],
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

test('the size a caller gives for its answer goes to the read, and the window gives none', async () => {
  const asked = [];
  const read = (kind) => async (row, ...args) => { asked.push([kind, ...args]); return { entries: [] }; };
  const { rec } = sessionsRig({ transcripts: { since: read('since'), tail: read('tail'), before: read('before') } });
  await rec.invoke('read-session-entries', 's1', undefined, 4096);
  await rec.invoke('read-session-tail', 's1', 500, 4096);
  await rec.invoke('read-session-before', 's1', 40, 10, 4096);
  await rec.invoke('read-session-tail', 's1', 500);
  assert.deepEqual(asked, [['since', 0, 4096], ['tail', 500, 4096], ['before', 40, 10, 4096], ['tail', 500, undefined]]);
});

test('the reading channels answer an error for a session that is not in the cache', async () => {
  const { rec } = sessionsRig();
  const missing = { error: 'Session not found in cache' };
  assert.deepEqual(await rec.invoke('read-session-jsonl', 'nope'), missing);
  assert.deepEqual(await rec.invoke('get-session-last-message', 'nope'), missing);
  assert.deepEqual(await rec.invoke('read-session-entries', 'nope', 0), missing);
  assert.deepEqual(await rec.invoke('read-session-tail', 'nope', 3), missing);
  assert.deepEqual(await rec.invoke('read-session-before', 'nope', 1, 3), missing);
});

test('the reading channels answer the message of a read that failed', async () => {
  const { rec } = sessionsRig();
  assert.deepEqual(await rec.invoke('read-session-jsonl', 'bad'), { error: 'cannot read' });
  assert.deepEqual(await rec.invoke('get-session-last-message', 'bad'), { error: 'cannot read' });
  assert.deepEqual(await rec.invoke('read-session-entries', 'bad', 0), { error: 'cannot read since' });
  assert.deepEqual(await rec.invoke('read-session-tail', 'bad', 3), { error: 'cannot read since' });
  assert.deepEqual(await rec.invoke('read-session-before', 'bad', 1, 3), { error: 'cannot read since' });
});

test('get-session-states reports the states of every live PTY', () => {
  const activeSessions = new Map([['a', { pty: {} }], ['b', { pty: {} }]]);
  assert.deepEqual(sessionsRig({ activeSessions }).rec.invoke('get-session-states'), { count: 2 });
});

test('get-session-launch gives a window what main kept of the start of a session, or none', () => {
  const { rec } = sessionsRig();
  sessionLaunches.remember('started-1', { initialPrompt: 'go', launch: { parent: 'boss' } });
  sessionLaunches.remember('s1', { initialPrompt: 'go' });
  assert.deepEqual(rec.invoke('get-session-launch', 'started-1'), { options: { initialPrompt: 'go' } });
  assert.equal(rec.invoke('get-session-launch', 'never-started'), null);
  assert.equal(rec.invoke('get-session-launch', 's1'), null, 'it has a transcript: a row in the cache');
  assert.equal(rec.invoke('get-session-launch', 7), null);
});

test('the launches kept in the database come back as the handlers are registered; a database that fails is logged and costs nothing', () => {
  const database = memoryDatabase();
  const { createLaunchStore } = load('app/session-launch-store');
  createLaunchStore(database, { error: () => {} }).save('back-1', { initialPrompt: 'the first prompt', forkFrom: 'src' }, 'hc');
  const { rec, log } = sessionsRig({ dbModule: { ...sessionsRig().ctx.dbModule, database } });
  assert.deepEqual(rec.invoke('get-session-launch', 'back-1'), { options: { initialPrompt: 'the first prompt', forkFrom: 'src' } });
  assert.deepEqual(log, []);
  rec.invoke('forget-session-launch', 'back-1');
  assert.deepEqual(database.prepare('SELECT sessionId FROM session_launches').all(), [], 'and goes from the database');
  const failing = sessionsRig({ dbModule: { ...sessionsRig().ctx.dbModule, database: undefined } });
  assert.deepEqual(failing.log.map(entry => entry.slice(0, 2)), [['error', '[session-launches] they are not kept across a restart']]);
  assert.equal(failing.rec.invoke('get-session-launch', 'back-1'), null);
});

test('forget-session-launch lets go of what main kept of the start of a session whose row the user dismissed', () => {
  const { rec } = sessionsRig();
  sessionLaunches.remember('dismissed-1', { initialPrompt: 'go' });
  assert.equal(rec.invoke('forget-session-launch', 'dismissed-1'), undefined);
  assert.equal(rec.invoke('get-session-launch', 'dismissed-1'), null);
  assert.equal(rec.invoke('forget-session-launch', 7), undefined);
});

test('session-notices are published and handed to the alerts', () => {
  const { rec, log } = sessionsRig();
  rec.send('session-notices', [{ id: 'n' }]);
  assert.deepEqual(log, [['publish', [{ id: 'n' }]], ['alerts', [{ id: 'n' }]]]);
});

test('front-session records the session in front only when the main window says so', () => {
  const main = { webContents: { id: 'main' } };
  const { rec, log, ctx } = sessionsRig({ mainWindow: main });
  rec.sendWith('front-session', { sender: main.webContents }, 's1');
  assert.equal(ctx.frontSessionId, 's1');
  rec.sendWith('front-session', { sender: main.webContents }, 7);
  assert.equal(ctx.frontSessionId, null);
  rec.sendWith('front-session', { sender: { id: 'other' } }, 's2');
  rec.sendWith('front-session', null, 's2');
  assert.equal(ctx.frontSessionId, null);
  assert.deepEqual(log, ['refresh', 'refresh']);
  const without = sessionsRig({ mainWindow: null });
  without.rec.sendWith('front-session', { sender: main.webContents }, 's1');
  assert.deepEqual([without.ctx.frontSessionId, without.log], [null, []]);
});

test('launch-session hands the spec to the launcher, an empty one when there is none, as one of the phone', () => {
  const { rec } = sessionsRig();
  assert.deepEqual(rec.invoke('launch-session', { cli: 'claude' }), { launched: { cli: 'claude' }, trusted: { origin: 'phone' } });
  assert.deepEqual(rec.invoke('launch-session', null), { launched: {}, trusted: { origin: 'phone' } });
});

// --- terminals ---

function terminalsRig(activeSessions, sessionsReady = Promise.resolve()) {
  const rec = recorder();
  const typed = [];
  load('ipc/terminals').register(rec.ipcMain, {
    activeSessions,
    sessionsReady,
    squadDelivery: { onUserInput: (id, data) => typed.push([id, data]) },
    terminalEngineStatus: { engine: 'xterm' },
  });
  return { rec, typed };
}

test('get-active-terminals lists the plain terminals that are still alive, with their project', async () => {
  const activeSessions = new Map([
    ['t1', { isPlainTerminal: true, projectPath: '/p', projectId: 'p1', trackId: 'tr', pty: {} }],
    ['t2', { isPlainTerminal: true, pty: {} }],
    ['t3', { isPlainTerminal: true, exited: true, pty: {} }],
    ['s1', { pty: {} }],
  ]);
  const { rec } = terminalsRig(activeSessions);
  assert.deepEqual(await rec.invoke('get-active-terminals'), [
    { sessionId: 't1', projectPath: '/p', projectId: 'p1', trackId: 'tr' },
    { sessionId: 't2', projectPath: undefined, projectId: null, trackId: null },
  ]);
});

test('get-terminal-engine answers the status of the engine', () => {
  assert.deepEqual(terminalsRig(new Map()).rec.invoke('get-terminal-engine'), { engine: 'xterm' });
});

test('terminal-input writes to the PTY of a live session, and tells the squad delivery what the user typed', () => {
  const writes = [];
  const pty = { write: (data) => writes.push(data) };
  const activeSessions = new Map([
    ['s1', { pty }],
    ['s2', { pty, realSessionId: 'real-2' }],
    ['s3', { pty, exited: true }],
  ]);
  const { rec, typed } = terminalsRig(activeSessions);
  rec.send('terminal-input', 's1', 'a');
  rec.send('terminal-input', 's2', 'b');
  rec.send('terminal-input', 's3', 'c');
  rec.send('terminal-input', 'nope', 'd');
  assert.deepEqual(writes, ['a', 'b']);
  assert.deepEqual(typed, [['s1', 'a'], ['real-2', 'b']]);
});

// The Stop of a terminal whose process is known: nothing of its tree is left, as with the Task Manager's Stop.
const stopRig = (stopTree, session) => sessionsRig({ processMonitor: { stopTree }, activeSessions: new Map([['s1', session]]) });

test('stop-session closes the terminal through the stop of its process tree', async () => {
  const killed = [];
  const session = { pty: { pid: 41, kill: () => killed.push('kill') } };
  const asked = [];
  const { rec } = stopRig(async (pid, stop) => { asked.push(pid); assert.deepEqual(killed, []); await stop(); return { ok: true }; }, session);
  assert.deepEqual(await rec.invoke('stop-session', 's1'), { ok: true });
  assert.deepEqual([asked, killed, session.stopRequested], [[41], ['kill'], true]);
});

test('stop-session logs what of the tree could not be stopped, and fails when the terminal cannot be closed', async () => {
  const left = stopRig(async (_pid, stop) => { await stop(); return { ok: false, error: 'could not list' }; }, { exited: false, pty: { pid: 41, kill() {} } });
  assert.deepEqual(await left.rec.invoke('stop-session', 's1'), { ok: true });
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.deepEqual(left.log.filter(([kind]) => kind === 'error'), [['error', '[stop-session]', 'could not list']]);

  const stuck = stopRig(async (_pid, stop) => { await stop(); return { ok: true }; }, { pty: { pid: 41, kill: () => { throw new Error('no pty'); } } });
  await assert.rejects(stuck.rec.invoke('stop-session', 's1'), /no pty/);

  const broken = stopRig(async () => { throw new Error('no table'); }, { pty: { pid: 41, kill() {} } });
  await assert.rejects(broken.rec.invoke('stop-session', 's1'), /no table/);
});

test('a session that ended meanwhile is not closed again', async () => {
  const session = { exited: false, pty: { pid: 41, kill: () => assert.fail('killed') } };
  const { rec } = stopRig(async (_pid, stop) => { session.exited = true; await stop(); return { ok: true }; }, session);
  assert.deepEqual(await rec.invoke('stop-session', 's1'), { ok: true });
});

test('stop-session never takes the tree of process 1, nor that of an OpenCode terminal', () => {
  for (const session of [{ pty: { pid: 1, kill() {} } }, { runtime: 'opencode', pty: { pid: 41, kill() {} } }]) {
    const { rec } = stopRig(() => assert.fail('a tree was taken'), session);
    assert.deepEqual(rec.invoke('stop-session', 's1'), { ok: true });
  }
});
