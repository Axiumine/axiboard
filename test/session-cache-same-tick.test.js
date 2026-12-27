// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const sessionCache = require(srcPaths.file('session-cache'));

const line = (type, content) => JSON.stringify({ type, cwd: '/tmp/proj', message: { role: type, content } }) + '\n';

/** The database calls a folder refresh makes, over rows kept in memory, as session_cache keeps them. */
function memoryDb() {
  const rows = new Map();
  const none = () => {};
  return {
    rows,
    db: {
      getCachedByFolder: (folder) => [...rows.values()].filter((row) => row.folder === folder),
      getCachedSession: (id) => rows.get(id) || null,
      upsertCachedSessions(sessions) {
        for (const s of sessions) rows.set(s.sessionId, { ...s });
      },
      getAllFolderMeta: () => new Map(),
      getAllMeta: () => new Map(),
      getAllCached: () => [...rows.values()],
      getSetting: () => ({}),
      getMeta: () => null,
      deleteCachedFolder: none,
      deleteCachedSession: none,
      deleteSearchFolder: none,
      deleteSearchSession: none,
      upsertSearchEntries: none,
      setFolderMeta: none,
      setSetting: none,
      setName: none,
      updateCachedAiTitle: () => 0,
      updateSearchTitle: none,
    },
  };
}

test('a transcript that grew in the clock tick of its last read is read again on the next refresh', (t) => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-same-tick-'));
  t.after(() => fs.rmSync(projectsDir, { recursive: true, force: true }));
  const file = path.join(projectsDir, 'proj', 'session.jsonl');
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, line('user', 'first question'));
  const { rows, db } = memoryDb();
  sessionCache.init({ PROJECTS_DIR: projectsDir, activeSessions: new Map(), getMainWindow: () => null, log: console, db });

  sessionCache.refreshFolder('proj');
  assert.equal(rows.get('session').messageCount, 1);

  // The append keeps the mtime the read saw, as one landing in the same clock tick does.
  const { atime, mtime } = fs.statSync(file);
  fs.appendFileSync(file, line('assistant', 'the answer'));
  fs.utimesSync(file, atime, mtime);
  sessionCache.refreshFolder('proj');
  assert.equal(rows.get('session').messageCount, 2, 'the size tells what the mtime does not');
  assert.equal(rows.get('session').indexedBytes, fs.statSync(file).size);

  const read = rows.get('session');
  sessionCache.refreshFolder('proj');
  assert.equal(rows.get('session'), read, 'read to its end: nothing to read again');
});
