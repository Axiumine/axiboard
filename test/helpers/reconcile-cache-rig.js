// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The transcripts and the fake database that test/reconcile-cache*.test.js index.
const test = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');

// An empty folder of these tests' own, for a PROJECTS_DIR with nothing in it: never os.tmpdir(), whose folders are
// other programs'. In it, a database that does not exist keeps the machine's real OpenCode one out of these tests
// (the OpenCode ones below point OPENCODE_DB at a fixture of their own).
const EMPTY = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-reconcile-'));
const NO_OPENCODE_DB = path.join(EMPTY, 'no-opencode.db');
process.env.OPENCODE_DB = NO_OPENCODE_DB;
test.after(() => fs.rmSync(EMPTY, { recursive: true, force: true }));

// Minimal valid session transcript: one line carries `cwd` (for deriveProjectPath)
// and a user message (so readSessionFile yields a non-null session).
function writeSession(folderPath, cwd) {
  fs.mkdirSync(folderPath, { recursive: true });
  const line = JSON.stringify({ type: 'user', cwd, message: { role: 'user', content: 'hello' } });
  fs.writeFileSync(path.join(folderPath, 'session.jsonl'), line + '\n', 'utf8');
}

// In-memory fake of the db layer that init() expects, recording which folders
// actually got (re)indexed (i.e. had refreshFolder do work and upsert sessions).
function makeFakeDb(metaMap, globalSettings = {}) {
  const indexedFolders = new Set();
  const cachedRows = [];
  return {
    indexedFolders,
    cachedRows,
    db: {
      deleteCachedFolder() {},
      getCachedByFolder() {
        return [];
      },
      getCachedSession() {
        return null;
      },
      upsertCachedSessions(sessions) {
        for (const s of sessions) {
          indexedFolders.add(s.folder);
          cachedRows.push(s);
        }
      },
      deleteCachedSession() {},
      deleteSearchFolder() {},
      deleteSearchSession() {},
      upsertSearchEntries() {},
      setFolderMeta(folder, projectPath, indexMtimeMs) {
        metaMap.set(folder, { folder, projectPath, indexMtimeMs });
      },
      getAllFolderMeta() {
        return metaMap;
      },
      getAllMeta() {
        return new Map();
      },
      getAllCached() {
        return cachedRows;
      },
      getSetting(key) {
        return key === 'global' ? globalSettings : {};
      },
      setSetting(key, value) {
        if (key !== 'global' || value === globalSettings) return;
        for (const existingKey of Object.keys(globalSettings)) delete globalSettings[existingKey];
        Object.assign(globalSettings, value);
      },
      getMeta() {
        return null;
      },
      setName() {},
      updateCachedAiTitle(sessionId, aiTitle, runtime) {
        const row = cachedRows.find((r) => r.sessionId === sessionId && r.runtime === runtime);
        if (!row) return 0;
        row.aiTitle = aiTitle;
        return 1;
      },
      updateSearchTitle() {},
    },
  };
}

// --- codex folders ---

const ROLLOUT = 'rollout-2026-08-26T11-55-02-01a03f6c-fdf9-7c83-86e3-c388f81d765c.jsonl';

function writeRollout(dayDir, cwd) {
  fs.mkdirSync(dayDir, { recursive: true });
  const lines = [
    { timestamp: '2026-08-26T10:00:00Z', type: 'session_meta', payload: { session_id: 'root', cwd } },
    { timestamp: '2026-08-26T10:00:01Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'text', text: 'hello' }] } },
  ];
  fs.writeFileSync(path.join(dayDir, ROLLOUT), lines.map((l) => JSON.stringify(l)).join('\n') + '\n', 'utf8');
}

module.exports = { EMPTY, NO_OPENCODE_DB, writeSession, makeFakeDb, writeRollout };
