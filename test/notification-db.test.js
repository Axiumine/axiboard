// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notifications in the app's own database: the store (notification-center.ts,
// tested whole in notification-store.test.js) on better-sqlite3, through db.ts.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// better-sqlite3 is built for Electron's ABI: db.ts runs under Electron-as-Node.
const electronBin = require('electron');

function run(code, dataDir) {
  const r = spawnSync(
    electronBin,
    [
      '-e',
      `const { NotificationStore } = require(${JSON.stringify(srcPaths.file('notification-center'))});
const db = new NotificationStore(require(${JSON.stringify(srcPaths.file('db.js'))}).database);\n${code}`,
    ],
    {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dataDir },
      encoding: 'utf8',
    },
  );
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

test('the notifications are in the database, and still there when the app starts again', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-notifications-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const made = run(
    `
    const alert = { sessionId: 'a', kind: 'finished', title: 'T', body: 'B', session: 'T', project: null };
    const own = db.add({ ...alert, at: 1000 });
    db.add({ ...alert, kind: 'attention', at: 2000 });
    const sent = db.add({ ...alert, kind: 'agent', title: 'Done', at: 3000 });
    const gone = db.add({ ...alert, kind: 'message', at: 4000 });
    db.move([sent, gone], 'unread', 'read', 5000);
    db.removeAll('read', 3500);
    db.moveAll('read', 'archived', 5000, 6000);
    db.rekey('a', 'b');
    console.log(JSON.stringify({ own, sent, swept: db.sweep({ archiveDays: 1, deleteDays: 1 }, 7000) }));
  `,
    dir,
  );
  assert.equal(made.swept, 0);
  const kept = run('console.log(JSON.stringify({ unread: db.page("unread"), archived: db.page("archived").items, gone: db.get(' + made.sent + ') }));', dir);
  assert.deepEqual(kept.unread.counts, { unread: 1, read: 0, archived: 1 });
  assert.deepEqual(
    kept.unread.items.map((i) => [i.id, i.sessionId, i.kind, i.count, i.lastAt]),
    [[made.own, 'b', 'attention', 2, 2000]],
  );
  assert.deepEqual(
    kept.archived.map((i) => [i.kind, i.box]),
    [['message', 'archived']],
  );
  assert.equal(kept.gone, null);
});

test('a database from before the setup warnings gets their column, and keeps what it had', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-notifications-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  run(
    `
    const { database } = require(${JSON.stringify(srcPaths.file('db.js'))});
    db.add({ sessionId: 'a', kind: 'agent', title: 'Old', body: '', session: 'T', project: null, at: 1 });
    database.exec('ALTER TABLE notifications DROP COLUMN setup');
    console.log(JSON.stringify(1));
  `,
    dir,
  );
  const got = run(
    `
    db.add({ sessionId: 'a', kind: 'agent', title: 'New', body: '', session: 'T', project: null, setup: 'p1', at: 2 });
    console.log(JSON.stringify(db.page('unread').items.map(i => [i.title, i.setup ?? null])));
  `,
    dir,
  );
  assert.deepEqual(got, [
    ['New', 'p1'],
    ['Old', null],
  ]);
});
