// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one-shot schedule's date in the database: kept across restarts, and the column added to a table from before it.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// better-sqlite3 is compiled for Electron's ABI: every DB-touching snippet runs under Electron-as-Node, in a data dir of its own.
const electronBin = require('electron');

function runInElectronNode(code, dataDir) {
  return spawnSync(electronBin, ['-e', code], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dataDir },
    encoding: 'utf8',
  });
}

test('a one-shot schedule keeps its date across restarts, and a table from before the date gets its column', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-schedule-once-'));
  try {
    const made = runInElectronNode(
      `
      const Database = require('better-sqlite3');
      const old = new Database(require('path').join(process.env.AXIBOARD_DATA_DIR, 'axiboard.db'));
      old.exec('CREATE TABLE schedules (id TEXT PRIMARY KEY, name TEXT NOT NULL, projectId TEXT, trackId TEXT, cwd TEXT, prompt TEXT NOT NULL, every TEXT NOT NULL, atHour INTEGER, atMinute INTEGER, weekday INTEGER, cron TEXT, cli TEXT, enabled INTEGER NOT NULL DEFAULT 1, catchUp INTEGER NOT NULL DEFAULT 0, sourceFile TEXT, lastRunAt TEXT, lastSessionId TEXT, created TEXT NOT NULL, sessionConfig TEXT)');
      old.prepare("INSERT INTO schedules (id, name, prompt, every, created) VALUES ('daily', 'Daily', 'Do', 'day', '2026-09-01T00:00:00Z')").run();
      old.close();
    `,
      dir,
    );
    assert.equal(made.status, 0, made.stderr);
    const r = runInElectronNode(
      `
      const assert = require('node:assert/strict');
      let db = require(${JSON.stringify(srcPaths.file('db'))});
      assert.equal(db.getSchedule('daily').runAt, null, 'the old row has no date');
      db.insertSchedule({ id: 'once', name: 'Once', cwd: '/project', prompt: 'Do it', every: 'once', runAt: '2026-12-24T09:30:00.000Z', created: '2026-09-01T00:00:00Z' });
      db.closeDb();
      delete require.cache[require.resolve(${JSON.stringify(srcPaths.file('db'))})];
      db = require(${JSON.stringify(srcPaths.file('db'))});
      assert.equal(db.getSchedule('once').runAt, '2026-12-24T09:30:00.000Z');
      db.updateSchedule('once', { runAt: '2026-12-25T10:00:00.000Z' });
      assert.equal(db.listSchedules().find(s => s.id === 'once').runAt, '2026-12-25T10:00:00.000Z');
      db.updateSchedule('once', { every: 'day', runAt: null });
      assert.equal(db.getSchedule('once').runAt, null);
      db.closeDb();
    `,
      dir,
    );
    assert.equal(r.status, 0, r.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
