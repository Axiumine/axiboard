// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// db.ts: who launched a session, its squad and its rekeys, and the rows of get-projects.
const srcPaths = require('../testing/paths');
const { runInElectronNode, inspectDb } = require('./helpers/db-schema-reconcile-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// A session that launches others: who launched it, its squad, and the hash of
// its control token. The row follows the session when its id changes.
function runLaunchScenario(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-db-launch-'));
  try {
    const r = runInElectronNode(
      `
      const assert = require('node:assert/strict');
      const db = require(${JSON.stringify(srcPaths.file('db.js'))});
      ${body}
      db.closeDb();
    `,
      dir,
    );
    assert.equal(r.status, 0, r.stderr || r.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('a launch is stored without touching the token hash or the other columns', () => {
  runLaunchScenario(`
    db.setName('s', 'Named');
    db.setControlTokenHash('s', 'hash-s');
    db.setSessionLaunch('s', { launchedBy: 'p', squadId: 'sq', squadName: 'codex-1' });
    let row = db.getMeta('s');
    assert.deepEqual([row.launchedBy, row.squadId, row.squadName, row.controlTokenHash, row.name], ['p', 'sq', 'codex-1', 'hash-s', 'Named']);
    // The first session of a squad has no parent.
    db.setSessionLaunch('first', { squadId: 'sq', squadName: 'claude-1' });
    assert.deepEqual([db.getMeta('first').launchedBy, db.getMeta('first').squadName], [null, 'claude-1']);
    // Setting the hash changes only the hash.
    db.setControlTokenHash('s', 'hash-2');
    row = db.getMeta('s');
    assert.deepEqual([row.launchedBy, row.squadId, row.controlTokenHash], ['p', 'sq', 'hash-2']);
    assert.equal(db.sessionIdForTokenHash('hash-2'), 's');
    assert.equal(db.sessionIdForTokenHash('hash-s'), null);
    assert.equal(db.sessionIdForTokenHash('nope'), null);
    assert.equal(db.sessionIdForTokenHash(''), null);
    assert.equal(db.sessionIdForTokenHash(null), null);
    db.setControlTokenHash('empty', null);
    assert.equal(db.sessionIdForTokenHash(''), null, 'sessions without a hash never match an empty one');
  `);
});

test('children and squads are counted from the launch columns', () => {
  runLaunchScenario(`
    db.setSessionLaunch('a', { launchedBy: 'p', squadId: 'sq', squadName: 'claude-1' });
    db.setSessionLaunch('b', { launchedBy: 'p', squadId: 'sq', squadName: 'codex-1' });
    db.setSessionLaunch('c', { launchedBy: 'a', squadId: 'other', squadName: 'x' });
    assert.equal(db.countLaunchedBy('p'), 2);
    assert.equal(db.countLaunchedBy('a'), 1);
    assert.equal(db.countLaunchedBy('nobody'), 0);
    assert.deepEqual(db.squadMembers('sq'), [
      { sessionId: 'a', squadName: 'claude-1', launchedBy: 'p' },
      { sessionId: 'b', squadName: 'codex-1', launchedBy: 'p' },
    ]);
    assert.deepEqual(db.squadMembers('none'), []);
  `);
});

test('rekeying a launch moves its row and its children', () => {
  runLaunchScenario(`
    db.setSessionLaunch('tmp', { launchedBy: 'p', squadId: 'sq', squadName: 'codex-1' });
    db.setControlTokenHash('tmp', 'h');
    db.setSessionLaunch('c1', { launchedBy: 'tmp' });
    db.rekeySessionLaunch('tmp', 'real');
    const real = db.getMeta('real');
    assert.deepEqual([real.launchedBy, real.squadId, real.squadName, real.controlTokenHash], ['p', 'sq', 'codex-1', 'h']);
    assert.equal(db.sessionIdForTokenHash('h'), 'real');
    assert.equal(db.getMeta('c1').launchedBy, 'real');
    const old = db.getMeta('tmp');
    assert.deepEqual([old.launchedBy, old.squadId, old.squadName, old.controlTokenHash], ['p', null, null, null], 'the old row keeps who started it alone');
    assert.deepEqual([db.squadMembers('sq').map(m => m.sessionId), db.countLaunchedBy('p')], [['real'], 1]);
  `);
});

test("rekeying a launch onto an existing row keeps that row's other columns", () => {
  runLaunchScenario(`
    db.setName('real', 'Mine');
    db.toggleStar('real');
    db.setSessionLaunch('tmp', { launchedBy: 'p', squadId: 'sq', squadName: 'codex-1' });
    db.setControlTokenHash('tmp', 'h');
    db.rekeySessionLaunch('tmp', 'real');
    const real = db.getMeta('real');
    assert.deepEqual([real.name, real.starred, real.launchedBy, real.controlTokenHash], ['Mine', 1, 'p', 'h']);
  `);
});

test('rekeying from a row without launch data leaves the target row alone, children still follow', () => {
  runLaunchScenario(`
    db.setName('tmp', 'No launch');
    db.setSessionLaunch('real', { launchedBy: 'p', squadId: 'sq', squadName: 'own' });
    db.setControlTokenHash('real', 'own-hash');
    db.setSessionLaunch('c1', { launchedBy: 'tmp' });
    db.rekeySessionLaunch('tmp', 'real');
    const real = db.getMeta('real');
    assert.deepEqual([real.launchedBy, real.squadName, real.controlTokenHash], ['p', 'own', 'own-hash']);
    assert.equal(db.getMeta('c1').launchedBy, 'real');
    assert.equal(db.getMeta('tmp').name, 'No launch');
    // A source that was never in the table changes nothing either.
    db.rekeySessionLaunch('ghost', 'real');
    assert.equal(db.getMeta('real').launchedBy, 'p');
    assert.equal(db.getMeta('ghost'), null);
  `);
});

test('rekeying a launch onto itself changes nothing, and a hash is never on two rows', () => {
  runLaunchScenario(`
    db.setSessionLaunch('x', { launchedBy: 'p', squadId: 'sq', squadName: 'n' });
    db.setControlTokenHash('x', 'h');
    db.setSessionLaunch('c', { launchedBy: 'x' });
    db.rekeySessionLaunch('x', 'x');
    assert.deepEqual([db.getMeta('x').launchedBy, db.getMeta('x').controlTokenHash, db.getMeta('c').launchedBy], ['p', 'h', 'x']);
    db.rekeySessionLaunch('x', 'y');
    db.rekeySessionLaunch('y', 'z');
    assert.equal(db.sessionIdForTokenHash('h'), 'z');
    assert.equal(db.getMeta('c').launchedBy, 'z');
    const rows = [...db.getAllMeta().values()].filter(r => r.controlTokenHash === 'h');
    assert.equal(rows.length, 1);
  `);
});

test('the rows of get-projects carry who launched a session and its squad name, never the hash', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-db-launch-rows-'));
  try {
    const result = runInElectronNode(
      `
      const assert = require('node:assert/strict');
      const db = require(${JSON.stringify(srcPaths.file('db.js'))});
      const cache = require(${JSON.stringify(srcPaths.file('session-cache.js'))});
      const activeSessions = new Map();
      cache.init({ PROJECTS_DIR: ${JSON.stringify(path.join(dir, 'projects'))}, activeSessions,
        getMainWindow: () => null, log: { info() {}, error() {}, warn() {}, debug() {} }, db });
      db.upsertCachedSessions([{ sessionId: 'child', folder: 'f', projectPath: '/Users/demo/app', summary: 's', firstPrompt: 'p',
        created: '2025-01-01T00:00:00Z', modified: '2025-01-02T00:00:00Z', messageCount: 1, runtime: 'claude' }]);
      db.setSessionLaunch('child', { launchedBy: 'parent', squadId: 'sq-secret-id', squadName: 'codex-1' });
      db.setControlTokenHash('child', 'hash-must-not-leak');
      db.setSessionLaunch('live', { launchedBy: 'parent', squadId: 'sq-secret-id', squadName: 'claude-2' });
      db.setControlTokenHash('live', 'hash-must-not-leak-2');
      activeSessions.set('live', { exited: false, isPlainTerminal: false, projectPath: '/Users/demo/app', runtime: 'claude', _openedAt: Date.now() });
      const projects = cache.buildProjectsFromCache(false);
      const sessions = projects.flatMap(p => p.sessions);
      const child = sessions.find(s => s.sessionId === 'child');
      const live = sessions.find(s => s.sessionId === 'live');
      assert.ok(child && live, JSON.stringify(sessions));
      assert.deepEqual([child.launchedBy, child.squadName], ['parent', 'codex-1']);
      assert.deepEqual([live.launchedBy, live.squadName], ['parent', 'claude-2']);
      const text = JSON.stringify(projects);
      assert.ok(!text.includes('hash-must-not-leak'), 'the token hash reached a row');
      assert.ok(!text.includes('sq-secret-id'), 'the squad id reached a row');
      assert.ok(!text.includes('controlTokenHash') && !text.includes('squadId'));
      db.closeDb();
    `,
      dir,
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// opencode-tools.js: which OpenCode sessions got Axiboard's text, so that
// only those are asked to drop it when they are resumed with the tools off.
test("an OpenCode session's text is recorded on its own row, without touching the rest", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-db-opencode-text-'));
  try {
    const out = runInElectronNode(
      `
      const db = require(${JSON.stringify(srcPaths.file('db.js'))});
      db.setName('ses_named', 'Mine');
      db.setSessionAssignment('ses_named', 'p1', null);
      db.setOpencodeText('ses_named', true);
      db.setOpencodeText('ses_new', true);
      const written = [db.getMeta('ses_named'), db.getMeta('ses_new')];
      db.setOpencodeText('ses_new', false);
      db.setOpencodeText('ses_none', false);
      console.log(JSON.stringify({ written, cleared: db.getMeta('ses_new'), none: db.getMeta('ses_none') }));
    `,
      dir,
    );
    assert.equal(out.status, 0, out.stderr);
    const { written, cleared, none } = JSON.parse(out.stdout.trim().split('\n').pop());
    assert.deepEqual([written[0].opencodeText, written[0].name, written[0].projectId], [1, 'Mine', 'p1']);
    assert.equal(written[1].opencodeText, 1, 'a session without a row gets one');
    assert.equal(cleared.opencodeText, null);
    assert.equal(none, null, 'clearing makes no row');
    const state = inspectDb(dir);
    assert.ok(state.metaCols.includes('opencodeText'), 'a new database has the column');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
