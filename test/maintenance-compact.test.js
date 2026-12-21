// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Compacting the app's own database (src/main/maintenance/compact.ts), as the
// indexing worker does it (jobs.ts, src/workers/index-sessions.ts), and as the
// quit does. better-sqlite3 is built for Electron's ABI: each check runs under
// Electron as Node, with a data folder of its own.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const paths = require('../testing/paths');

const file = name => JSON.stringify(paths.file(name));

/** Runs `script` with the open database; `ALL ASSERTIONS RAN` is what it prints at its end. */
async function underElectron(script) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-compact-'));
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: path.join(dir, 'data'), HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), XDG_DATA_HOME: path.join(home, '.local', 'share') };
  for (const name of ['CLAUDE_CONFIG_DIR', 'OPENCODE_DB']) delete env[name];
  try {
    const child = spawn(require('electron'), ['-e', `
      const assert = require('node:assert/strict');
      const fs = require('node:fs');
      const path = require('node:path');
      const db = require(${file('db')});
      const { database } = db;
      const compacting = require(${file('src/main/maintenance/compact')});
      const { SessionIndexer } = require(${file('session-indexer')});
      const { FactoryStore } = require(${file('src/main/factory/store')});
      const { createLaunchStore } = require(${file('src/main/app/session-launch-store')});
      const { DatabaseMaintenance } = require(${file('src/main/maintenance/service')});
      const DB = path.join(process.env.AXIBOARD_DATA_DIR, 'axiboard.db');
      const words = (seed, count) => Array.from({ length: count }, (_, i) => 'word' + ((seed * 7919 + i * 104729) % 1000003).toString(36)).join(' ');
      /** Texts that are written again and again, as those of a session that works. */
      const fill = (rounds, sessions = 20, count = 3000) => {
        for (let round = 0; round < rounds; round++) {
          db.upsertSearchEntries(Array.from({ length: sessions }, (_, i) => ({ id: 's' + i, type: 'session', folder: 'f', title: 'Session ' + i, body: words(round * 100 + i, count) + ' elephant' })));
        }
      };
      const alive = setInterval(() => {}, 1000);
      (async () => {
        ${script}
        clearInterval(alive);
        console.log('ALL ASSERTIONS RAN');
      })().catch(err => { console.error(err); process.exit(1); });
    `], { cwd: path.join(__dirname, '..'), env });
    let out = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { out += chunk; });
    const status = await new Promise((resolve) => { child.on('close', resolve); });
    assert.equal(status, 0, out);
    assert.match(out, /ALL ASSERTIONS RAN/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('the database', { concurrency: 3 }, async (t) => {
  await Promise.all([
    t.test('it shrinks on the disk, and what it holds is as it was', () => underElectron(`
      fill(6);
      const factory = new FactoryStore(database, { now: () => new Date(0) });
      for (let i = 0; i < 30; i++) factory.addEvent('p', 'j', 'k', i);
      const launches = createLaunchStore(database, console);
      for (const id of ['c', 'a', 'b', 'd']) launches.save(id, { id }, 'hc');
      launches.remove('a');
      database.exec("DELETE FROM factory_events WHERE data IN ('3', '4')");
      const found = db.searchSessionIds('elephant', ['s0', 's19']).toSorted();
      const events = factory.events('p', 'j');
      const order = launches.load();
      const { before, after } = compacting.compact(database);
      assert.ok(after < before, before + ' -> ' + after);
      assert.equal(compacting.sizeOf(database).bytes, after);
      assert.equal(compacting.sizeOf(database).freeBytes, 0);
      assert.equal(fs.statSync(DB).size, after, 'the file itself is smaller');
      assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
      assert.deepEqual(db.searchSessionIds('elephant', ['s0', 's19']).toSorted(), found);
      assert.deepEqual(factory.events('p', 'j'), events, 'the events keep their order');
      assert.deepEqual(launches.load(), order, 'the launches keep their order');
      const space = compacting.spaceOf(database);
      assert.equal(space.parts[0].part, 'search');
      assert.equal(space.parts.reduce((sum, { bytes }) => sum + bytes, 0), after, 'every page is counted once');
      assert.throws(() => compacting.compact(database, () => after * 2), /The disk needs \\d+ MB free to compact the database/);
    `)),
    t.test('the worker does it between its other jobs, and says when it was stopped', () => underElectron(`
      fill(4);
      const errors = [];
      let turns = 0;
      const indexer = new SessionIndexer({ projectsDir: path.join(process.env.AXIBOARD_DATA_DIR, 'projects'), onError: err => errors.push(err), onActivity: () => { turns++; } });
      const [merged, compacted] = await Promise.all([indexer.maintain({ kind: 'merge-search' }), indexer.maintain({ kind: 'compact' })]);
      assert.deepEqual(merged, { done: true });
      assert.ok(compacted.compacted.after < compacted.compacted.before);
      assert.ok(compacted.compacted.ms >= 0);
      assert.equal(turns, 0, 'the actions are not read for it');
      assert.deepEqual(db.searchSessionIds('elephant', ['s0']), ['s0'], 'the main process reads the new file');
      db.setSetting('after', 1);
      assert.deepEqual(errors, [], 'the indexing did not fail');
      const waiting = indexer.maintain({ kind: 'compact' });
      await indexer.close();
      assert.deepEqual(await waiting, { error: 'Indexer closed' });
    `)),
    t.test('the merge goes a step at a time and leaves the search whole; the quit compacts what is empty', () => underElectron(`
      fill(8);
      const before = compacting.spaceOf(database);
      let rests = 0;
      await compacting.mergeSearch(database, async () => { rests++; }, 40);
      assert.ok(rests >= 2, 'other writes may go in between');
      assert.ok(compacting.sizeOf(database).freeBytes > before.freeBytes, 'what the index kept of old texts counts as empty');
      assert.deepEqual(db.searchSessionIds('elephant', ['s7']), ['s7']);
      database.exec("INSERT INTO search_fts(search_fts) VALUES ('integrity-check')");
      database.exec('CREATE TABLE ballast (x)');
      database.prepare('INSERT INTO ballast SELECT zeroblob(1048576) FROM json_each(?)').run(JSON.stringify(Array.from({ length: 60 })));
      database.exec('DROP TABLE ballast');
      const size = fs.statSync(DB).size;
      let closed = 0;
      const logged = [];
      const maintenance = new DatabaseMaintenance({ database, getSetting: db.getSetting, setSetting: db.setSetting, changed: () => {}, isHurried: () => false,
        indexer: { maintain: async () => ({ done: true }), close: async () => { closed++; } }, log: { info: text => logged.push(text), error: (...args) => assert.fail(args.join(' ')) } });
      maintenance.beforeClosing();
      assert.equal(closed, 1);
      assert.match(logged[0], /compacted in \\d+ ms/);
      assert.ok(fs.statSync(DB).size < 40 * compacting.MB, size + ' -> ' + fs.statSync(DB).size);
    `)),
  ]);
});
