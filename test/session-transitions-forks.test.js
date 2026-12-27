// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-transitions.ts: forks started with the id chosen for them, whose key is their real id.
const srcPaths = require('../testing/paths');
const { modeRows, snapshotRows, appFork, branchOf, world, waitingFork } = require('./helpers/session-transitions-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// Real database: the source and its claimed fork each keep their own token and parent.
const electronBin = require('electron');

test("a session's own transcript is never a change of id, a plan with ExitPlanMode in it included", () => {
  const w = world([['P', 'P', {}]]);
  try {
    // One row is enough for the old plan match: its slug and plan content, and ExitPlanMode in the tail of the same file.
    w.write('P', { type: 'user', sessionId: 'P', slug: 'calm-river', planContent: 'the plan', message: 'ExitPlanMode' });
    w.detect();
    assert.equal(w.sessions.P.realSessionId, undefined);
    assert.equal(w.activeSessions.get('P'), w.sessions.P);
    assert.deepEqual(w.rekeyed, []);
    assert.deepEqual(w.events, []);
    assert.ok(w.sessions.P.knownJsonlFiles.has('P.jsonl'), 'it counts as known');
  } finally {
    w.cleanup();
  }
});

// A fork that an older build started under a temporary id and herdr-core kept running.

test('a waiting fork of an older build gets its id from the file the CLI writes, from every state that has the snapshots', () => {
  for (const [state, rows] of [
    ['snapshots, no user row yet', appFork('W-id', { user: false })],
    ['with its user row at the first look', appFork('W-id')],
    ['only the snapshots', snapshotRows()],
  ]) {
    const w = world([['W', 'temp-w', waitingFork('A')]]);
    try {
      w.write('W-id', ...rows);
      w.detect();
      assert.equal(w.sessions.W.realSessionId, 'W-id', state);
      assert.equal(w.sessions.W.pendingLaunch, null);
      assert.equal(w.activeSessions.get('W-id'), w.sessions.W);
      assert.deepEqual(w.rekeyed, [['temp-w', 'W-id']]);
    } finally {
      w.cleanup();
    }
  }
});

test('a waiting fork of an older build does not take a plan transcript or the /branch of a live session', () => {
  // Plan: its rows carry the plan's own id, a slug and plan content.
  let w = world([
    ['W', 'temp-w', waitingFork('Z')],
    ['A', 'A', {}],
  ]);
  try {
    w.write('A', { type: 'assistant', slug: 'calm-river', message: 'ExitPlanMode' });
    w.sessions.A.knownJsonlFiles = new Set(['A.jsonl']);
    w.write('P', ...modeRows('P'), ...snapshotRows(), { type: 'user', sessionId: 'P', slug: 'calm-river', planContent: 'the plan' });
    w.detect();
    assert.equal(w.sessions.W.realSessionId, undefined);
    assert.equal(w.sessions.W.pendingLaunch !== null, true);
    assert.equal(w.sessions.A.realSessionId, 'P');
  } finally {
    w.cleanup();
  }
  // /branch in A names A as its source, not the waiting fork's.
  w = world([
    ['W', 'temp-w', waitingFork('Z')],
    ['A', 'A', {}],
  ]);
  try {
    w.write('C', ...branchOf('C', 'A'));
    w.detect();
    assert.equal(w.sessions.W.realSessionId, undefined);
    assert.equal(w.sessions.A.realSessionId, 'C');
    assert.deepEqual(w.rekeyed, [['A', 'C']]);
  } finally {
    w.cleanup();
  }
});

test('with the real database, a live source and its claimed fork keep their own tokens, parents and squad names', () => {
  for (const order of ['source first', 'fork first']) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-transitions-db-'));
    try {
      const r = spawnSync(
        electronBin,
        [
          '-e',
          `
        const assert = require('node:assert/strict');
        const fs = require('fs');
        const path = require('path');
        const db = require(${JSON.stringify(srcPaths.file('db'))});
        const transitions = require(${JSON.stringify(srcPaths.file('session-transitions'))});
        const projectsDir = path.join(process.env.AXIBOARD_DATA_DIR, 'projects');
        const folder = '-Users-demo-app';
        fs.mkdirSync(path.join(projectsDir, folder), { recursive: true });
        fs.writeFileSync(path.join(projectsDir, folder, 'B.jsonl'),
          JSON.stringify({ type: 'user', sessionId: 'B', forkedFrom: { sessionId: 'A' }, message: 'hi' }) + '\\n');
        db.setSessionLaunch('A', { launchedBy: 'root', squadId: 'sq', squadName: 'claude-1' });
        db.setControlTokenHash('A', 'hash-A');
        db.setSessionLaunch('B', { launchedBy: 'A', squadId: 'sq', squadName: 'codex-1' });
        db.setControlTokenHash('B', 'hash-B');
        db.setSessionLaunch('child', { launchedBy: 'A' });
        const base = { exited: false, isPlainTerminal: false, projectFolder: folder };
        const a = { ...base, knownJsonlFiles: new Set() };
        const b = { ...base, forkFrom: 'A', realSessionId: 'B', knownJsonlFiles: new Set(['B.jsonl']) };
        const entries = ${JSON.stringify(order)} === 'source first' ? [['A', a], ['B', b]] : [['B', b], ['A', a]];
        const activeSessions = new Map(entries);
        transitions.init({ PROJECTS_DIR: projectsDir, activeSessions, log: { info() {}, debug() {}, error() {} },
          rekeyMcpServer() {}, rekeySessionLaunch: db.rekeySessionLaunch });
        transitions.detectSessionTransitions(folder);
        assert.equal(activeSessions.get('A'), a);
        assert.equal(activeSessions.get('B'), b);
        assert.equal(db.sessionIdForTokenHash('hash-A'), 'A');
        assert.equal(db.sessionIdForTokenHash('hash-B'), 'B');
        const meta = db.getMeta('B');
        assert.deepEqual([meta.launchedBy, meta.squadName], ['A', 'codex-1']);
        assert.equal(db.getMeta('A').launchedBy, 'root');
        assert.equal(db.getMeta('child').launchedBy, 'A', 'the source keeps its children');
        db.closeDb();
      `,
        ],
        {
          cwd: path.join(__dirname, '..'),
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dir },
          encoding: 'utf8',
        },
      );
      assert.equal(r.status, 0, `${order}: ${r.stderr || r.stdout}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("with the real database, an identified fork does not take its source's transcript or its token", () => {
  for (const order of ['source first', 'fork first']) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-transitions-db-'));
    try {
      const r = spawnSync(
        electronBin,
        [
          '-e',
          `
        const assert = require('node:assert/strict');
        const fs = require('fs');
        const path = require('path');
        const db = require(${JSON.stringify(srcPaths.file('db'))});
        const transitions = require(${JSON.stringify(srcPaths.file('session-transitions'))});
        const projectsDir = path.join(process.env.AXIBOARD_DATA_DIR, 'projects');
        const folder = '-Users-demo-app';
        fs.mkdirSync(path.join(projectsDir, folder), { recursive: true });
        fs.writeFileSync(path.join(projectsDir, folder, 'X.jsonl'),
          JSON.stringify({ type: 'user', sessionId: 'X', forkedFrom: { sessionId: 'A' }, message: 'hi' }) + '\\n');
        db.setSessionLaunch('A', { launchedBy: 'root', squadId: 'sq', squadName: 'claude-1' });
        db.setControlTokenHash('A', 'hash-A');
        db.setSessionLaunch('F', { launchedBy: 'A', squadId: 'sq', squadName: 'codex-1' });
        db.setControlTokenHash('F', 'hash-F');
        const base = { exited: false, isPlainTerminal: false, projectFolder: folder };
        const a = { ...base, knownJsonlFiles: new Set() };
        const f = { ...base, forkFrom: 'A', pendingLaunch: null, knownJsonlFiles: new Set(['F.jsonl']) };
        const entries = ${JSON.stringify(order)} === 'source first' ? [['A', a], ['F', f]] : [['F', f], ['A', a]];
        const activeSessions = new Map(entries);
        transitions.init({ PROJECTS_DIR: projectsDir, activeSessions, log: { info() {}, debug() {}, error() {} },
          rekeyMcpServer() {}, rekeySessionLaunch: db.rekeySessionLaunch });
        transitions.detectSessionTransitions(folder);
        // A forked inside its own CLI and is X now; F is untouched.
        assert.equal(activeSessions.get('X'), a);
        assert.equal(activeSessions.get('F'), f);
        assert.equal(db.sessionIdForTokenHash('hash-A'), 'X');
        assert.equal(db.sessionIdForTokenHash('hash-F'), 'F');
        const meta = db.getMeta('F');
        assert.deepEqual([meta.launchedBy, meta.squadName], ['X', 'codex-1'], 'F follows its parent to the new id and keeps its own data');
        assert.deepEqual([db.getMeta('X').launchedBy, db.getMeta('X').squadName], ['root', 'claude-1']);
        db.closeDb();
      `,
        ],
        {
          cwd: path.join(__dirname, '..'),
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dir },
          encoding: 'utf8',
        },
      );
      assert.equal(r.status, 0, `${order}: ${r.stderr || r.stdout}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('with the real database, a live session and a new fork of a session branched from it keep their own tokens', () => {
  for (const order of ['source first', 'fork first']) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-transitions-db-'));
    try {
      const r = spawnSync(
        electronBin,
        [
          '-e',
          `
        const assert = require('node:assert/strict');
        const fs = require('fs');
        const path = require('path');
        const db = require(${JSON.stringify(srcPaths.file('db'))});
        const transitions = require(${JSON.stringify(srcPaths.file('session-transitions'))});
        const projectsDir = path.join(process.env.AXIBOARD_DATA_DIR, 'projects');
        const folder = '-Users-demo-app';
        fs.mkdirSync(path.join(projectsDir, folder), { recursive: true });
        // The fork's rows carry its own id; its first user row inherits the older ancestor G.
        const rows = [
          { type: 'mode', mode: 'normal', sessionId: 'B' }, { type: 'file-history-snapshot', messageId: 'm1', snapshot: {} },
          { type: 'user', sessionId: 'B', forkedFrom: { sessionId: 'G' }, message: 'hi' },
        ];
        fs.writeFileSync(path.join(projectsDir, folder, 'B.jsonl'), rows.map(r => JSON.stringify(r)).join('\\n') + '\\n');
        db.setSessionLaunch('G', { launchedBy: 'root', squadId: 'sq', squadName: 'claude-1' });
        db.setControlTokenHash('G', 'hash-G');
        db.setSessionLaunch('B', { launchedBy: 'Z', squadId: 'sq', squadName: 'codex-1' });
        db.setControlTokenHash('B', 'hash-B');
        const base = { exited: false, isPlainTerminal: false, projectFolder: folder };
        const g = { ...base, knownJsonlFiles: new Set() };
        const b = { ...base, forkFrom: 'Z', pendingLaunch: null, knownJsonlFiles: new Set() };
        const entries = ${JSON.stringify(order)} === 'source first' ? [['G', g], ['B', b]] : [['B', b], ['G', g]];
        const activeSessions = new Map(entries);
        transitions.init({ PROJECTS_DIR: projectsDir, activeSessions, log: { info() {}, debug() {}, error() {} },
          rekeyMcpServer() {}, rekeySessionLaunch: db.rekeySessionLaunch });
        transitions.detectSessionTransitions(folder);
        assert.equal(activeSessions.get('G'), g);
        assert.equal(activeSessions.get('B'), b);
        assert.equal(db.sessionIdForTokenHash('hash-G'), 'G');
        assert.equal(db.sessionIdForTokenHash('hash-B'), 'B');
        const meta = db.getMeta('B');
        assert.deepEqual([meta.launchedBy, meta.squadName], ['Z', 'codex-1']);
        assert.equal(db.getMeta('G').launchedBy, 'root');
        db.closeDb();
      `,
        ],
        {
          cwd: path.join(__dirname, '..'),
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dir },
          encoding: 'utf8',
        },
      );
      assert.equal(r.status, 0, `${order}: ${r.stderr || r.stdout}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
