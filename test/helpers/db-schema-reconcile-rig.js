// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// db.ts run under Electron over a data folder of its own, for test/db-schema-reconcile*.test.js.
const srcPaths = require('../../testing/paths');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const path = require('path');
// better-sqlite3 is compiled for Electron's ABI, so plain `node` cannot load
// it (or db.js). Run every DB-touching snippet under Electron-as-Node instead.
// Under plain node, require('electron') returns the path to the binary.
const electronBin = require('electron');

const APP_DIR = path.join(__dirname, '..', '..');

function runInElectronNode(code, dataDir) {
  return spawnSync(electronBin, ['-e', code], {
    cwd: APP_DIR,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dataDir },
    encoding: 'utf8',
  });
}

// db.js opens its database at require() time, so each scenario loads it in a
// fresh child process pointed at an isolated data dir.
function loadDbModule(dataDir) {
  return runInElectronNode(`require(${JSON.stringify(srcPaths.file('db.js'))})`, dataDir);
}

function inspectDb(dataDir) {
  const r = runInElectronNode(
    `
    const Database = require('better-sqlite3');
    const db = new Database(require('path').join(process.env.AXIBOARD_DATA_DIR, 'axiboard.db'), { readonly: true });
    console.log(JSON.stringify({
      cols: db.prepare('PRAGMA table_info(session_cache)').all().map(c => c.name),
      metaCols: db.prepare('PRAGMA table_info(session_meta)').all().map(c => c.name),
      projectCols: db.prepare('PRAGMA table_info(projects)').all().map(c => c.name),
      tables: db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(t => t.name),
      cacheCount: db.prepare('SELECT COUNT(*) AS n FROM session_cache').get().n,
      metaCount: db.prepare('SELECT COUNT(*) AS n FROM cache_meta').get().n,
      version: db.prepare("SELECT value FROM settings WHERE key = 'db_version'").get()?.value,
    }));
  `,
    dataDir,
  );
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

const PROJECT_TABLES = ['projects', 'project_folders', 'tracks'];

module.exports = { runInElectronNode, loadDbModule, inspectDb, PROJECT_TABLES };
