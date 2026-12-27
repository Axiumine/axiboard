// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/pending-launch.ts: which sessions wait for an id, which transcript is theirs, and the sweep of the
// folders where it can turn up.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createPendingLaunch } = require(srcPaths.file('src/main/app/pending-launch.ts'));

function setup({ sessions = {}, harnesses = {}, over = {} } = {}) {
  const calls = [];
  const claimed = new Set(over.claimed || []);
  const errors = [];
  const activeSessions = new Map(Object.entries(sessions));
  const context = {
    activeSessions,
    DEFAULT_HARNESS: 'claude',
    PROJECTS_DIR: '/claude/projects',
    getHarness: (id) => harnesses[id || 'claude'],
    fs: { statSync: (file) => (over.stat ? over.stat(file) : { mtimeMs: 1000 }) },
    path,
    log: { info: (...a) => calls.push(['info', a.join(' ')]), error: (...a) => errors.push(a.map(String).join(' ')) },
    emit: (...args) => calls.push(['emit', ...args]),
    dbModule: {
      rekeyScheduleSession: (...a) => {
        calls.push(['schedule', ...a]);
        if (over.scheduleThrows) throw new Error('schedule');
      },
      rekeySessionLaunch: (...a) => {
        calls.push(['launch', ...a]);
        if (over.launchThrows) throw new Error('launch');
      },
    },
    claimSessionId: (id) => claimed.add(id),
    isSessionIdClaimed: (id) => claimed.has(id),
    rekeyMcpServer: (...a) => calls.push(['mcp', ...a]),
    moveSessionAssignment: (...a) => {
      calls.push(['move', ...a]);
      if (over.moveThrows) throw new Error('move');
    },
    rekeyPlanLinks: (...a) => calls.push(['plans', ...a]),
  };
  return { api: createPendingLaunch(() => context), context, calls, errors, claimed };
}

const codexLike = (extra = {}) => ({
  id: 'codex',
  matchesLaunch: (signals, pending) => signals.tag === pending.tag,
  readLaunchSignals: (file) => ({ sessionId: `id-${file}`, tag: file.includes('mine') ? 't1' : 'other' }),
  ...extra,
});
const waiting = (extra = {}) => ({ runtime: 'codex', pendingLaunch: { tag: 't1', spawnedAt: 5000 }, realSessionId: null, exited: false, ...extra });

test('a session takes the transcript that matches its launch, and everything follows its new id', () => {
  const relabels = [];
  const session = waiting({ projectId: 'p1', pty: { relabel: (labels) => relabels.push(labels) } });
  const s = setup({ sessions: { temp: session }, harnesses: { codex: codexLike() } });
  s.api.resolvePendingLaunches(['/a/other.jsonl', '/a/mine.jsonl', '/a/mine2.jsonl']);
  assert.equal(session.realSessionId, 'id-/a/mine.jsonl');
  assert.equal(session.pendingLaunch, null);
  assert.deepEqual([...s.context.activeSessions.keys()], ['id-/a/mine.jsonl']);
  assert.deepEqual(relabels, [{ sid: 'id-/a/mine.jsonl', pendingTag: '', pendingSpawnedAt: '' }]);
  assert.deepEqual(
    s.calls.map((c) => c[0]),
    ['info', 'mcp', 'move', 'plans', 'schedule', 'launch', 'emit'],
  );
  assert.match(s.calls[0][1], /temp → id-\/a\/mine\.jsonl \(originator=none\)/);
  assert.deepEqual(s.calls.at(-1), ['emit', 'session-detected', 'temp', 'id-/a/mine.jsonl']);
  assert.equal(s.claimed.has('id-/a/mine.jsonl'), true);
});

test('the originator of a launch is logged when the transcript names one', () => {
  const session = waiting();
  const s = setup({ sessions: { temp: session }, harnesses: { codex: codexLike({ readLaunchSignals: () => ({ sessionId: 'r1', tag: 't1', originator: 'codex_cli' }) }) } });
  s.api.resolvePendingLaunches(['/a/x.jsonl']);
  assert.match(s.calls[0][1], /originator=codex_cli/);
  assert.equal(session.pty, undefined, 'a session with no pty has nothing to relabel');
});

test('sessions that are not waiting, or cannot be matched, are left alone', () => {
  const plain = waiting({ pendingLaunch: null });
  const exited = waiting({ exited: true });
  const done = waiting({ realSessionId: 'known' });
  const noMatcher = waiting({ runtime: 'plain' });
  const otherCli = waiting({ runtime: 'opencode' });
  const noPty = waiting();
  const s = setup({
    sessions: { plain, exited, done, noMatcher, otherCli, noPty },
    harnesses: { codex: codexLike(), plain: { id: 'plain' }, opencode: codexLike({ id: 'opencode' }) },
  });
  s.api.resolvePendingLaunches(['/a/mine.jsonl'], 'codex');
  assert.deepEqual([plain.realSessionId, exited.realSessionId, noMatcher.realSessionId, otherCli.realSessionId], [null, null, null, null]);
  assert.equal(noPty.realSessionId, 'id-/a/mine.jsonl');
});

test('a transcript another session owns, or that was given out before, is skipped', () => {
  const session = waiting();
  const s = setup({ sessions: { temp: session, owner: { runtime: 'codex' } }, harnesses: { codex: codexLike({ readLaunchSignals: (file) => ({ sessionId: file.slice(1), tag: 't1' }) }) }, over: { claimed: ['old'] } });
  s.api.resolvePendingLaunches(['/owner', '/old', '/fresh']);
  assert.equal(session.realSessionId, 'fresh');
});

test('a failed move, schedule rekey or launch rekey is logged and the rest still happens', () => {
  const session = waiting({ projectId: 'p1' });
  const s = setup({ sessions: { temp: session }, harnesses: { codex: codexLike() }, over: { moveThrows: true, scheduleThrows: true, launchThrows: true } });
  s.api.resolvePendingLaunches(['/a/mine.jsonl']);
  assert.deepEqual(s.errors, ['[projects] assignment move failed Error: move', '[schedule] rekey failed Error: schedule', '[session-control] launch rekey failed Error: launch']);
  assert.equal(s.calls.at(-1)[0], 'emit');
});

test('hasPendingLaunches is true while one session waits for its transcript', () => {
  assert.equal(setup().api.hasPendingLaunches(), false);
  assert.equal(setup({ sessions: { a: waiting({ exited: true }), b: waiting({ realSessionId: 'x' }), c: waiting({ pendingLaunch: null }) } }).api.hasPendingLaunches(), false);
  assert.equal(setup({ sessions: { a: waiting() } }).api.hasPendingLaunches(), true);
});

test('pendingLaunchTags are the ids a database CLI was started on, for the sessions of that CLI', () => {
  const s = setup({
    sessions: {
      a: waiting({ runtime: 'opencode', pendingLaunch: { tag: 'ta', spawnedAt: 1 } }),
      b: waiting({ runtime: undefined, pendingLaunch: { tag: 'tb', spawnedAt: 1 } }),
      c: waiting({ runtime: 'opencode', pendingLaunch: { spawnedAt: 1 } }),
      d: waiting({ runtime: 'opencode', exited: true, pendingLaunch: { tag: 'td', spawnedAt: 1 } }),
      e: waiting({ runtime: 'opencode', realSessionId: 'r', pendingLaunch: { tag: 'te', spawnedAt: 1 } }),
      f: waiting({ runtime: 'codex', pendingLaunch: { tag: 'tf', spawnedAt: 1 } }),
    },
  });
  assert.deepEqual(s.api.pendingLaunchTags({ id: 'opencode' }), ['ta']);
  assert.deepEqual(s.api.pendingLaunchTags({ id: 'claude' }), ['tb']);
});

test('the sweep reads the folders of each CLI that has a waiting session, newest transcripts only', () => {
  const stats = new Map([
    ['/codex/2026/a.jsonl', 100000],
    ['/codex/2026/old.jsonl', 10],
    ['/claude/projects/-p/c.jsonl', 99999],
  ]);
  const resolved = [];
  const codex = codexLike({
    folderPrefix: 'codex:',
    listFolders: () => ['codex:2026'],
    folderPath: (rest) => `/codex/${rest}`,
    listTranscripts: (dir) => (dir === '/codex/2026' ? ['/codex/2026/a.jsonl', '/codex/2026/old.jsonl', '/codex/2026/vanished.jsonl'] : []),
    readLaunchSignals: (file) => {
      resolved.push(file);
      return { sessionId: file, tag: 'none' };
    },
  });
  const claude = {
    id: 'claude',
    matchesLaunch: () => false,
    folderPrefix: null,
    listFolders: () => ['-p'],
    listTranscripts: (dir) => (dir === '/claude/projects/-p' ? ['/claude/projects/-p/c.jsonl'] : []),
    readLaunchSignals: (file) => {
      resolved.push(file);
      return { sessionId: file };
    },
  };
  const s = setup({
    sessions: {
      a: waiting({ pendingLaunch: { tag: 't1', spawnedAt: 150000 } }),
      b: waiting({ pendingLaunch: { tag: 't2', spawnedAt: 100000 } }),
      c: { runtime: 'claude', pendingLaunch: { forkFrom: 'x', spawnedAt: 100000 }, realSessionId: null, exited: false },
      d: waiting({ exited: true }),
      e: waiting({ runtime: 'plain' }),
    },
    harnesses: { codex, claude, plain: { id: 'plain' } },
    over: {
      stat: (file) => {
        if (!stats.has(file)) throw new Error('vanished');
        return { mtimeMs: stats.get(file) };
      },
    },
  });
  s.api.sweepPendingLaunches();
  assert.deepEqual([...new Set(resolved)].sort(), ['/claude/projects/-p/c.jsonl', '/codex/2026/a.jsonl'], 'the earliest spawn (100000) less a minute: only transcripts touched since, and ones that can be read');
});

test('the sweep of a database CLI resolves by the tags of its launches, not by files', () => {
  const resolvedWith = [];
  const database = codexLike({
    id: 'opencode',
    watchPaths: () => ['/db'],
    matchesLaunch: (signals, pending) => signals.sessionId === pending.tag,
    readLaunchSignals: (tag) => {
      resolvedWith.push(tag);
      return { sessionId: tag };
    },
  });
  const session = waiting({ runtime: 'opencode', pendingLaunch: { tag: 'ses_1', spawnedAt: 1 } });
  const s = setup({ sessions: { temp: session }, harnesses: { opencode: database } });
  s.api.sweepPendingLaunches();
  assert.deepEqual(resolvedWith, ['ses_1']);
  assert.equal(session.realSessionId, 'ses_1');
});
