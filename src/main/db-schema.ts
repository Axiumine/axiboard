// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of the sessions (db.ts): made when missing, migrated, and brought to the columns this version needs.

import type Database from 'better-sqlite3';
import { migrate } from './db-open';

/** The tables of the sessions, their caches and the settings. */
export function createSessionTables(db: Database.Database): void {
  db.exec(`
  CREATE TABLE IF NOT EXISTS session_meta (
    sessionId TEXT PRIMARY KEY,
    name TEXT,
    starred INTEGER DEFAULT 0,
    archived INTEGER DEFAULT 0
  )
`);

  db.exec(`
  CREATE TABLE IF NOT EXISTS session_cache (
    sessionId TEXT PRIMARY KEY,
    folder TEXT NOT NULL,
    projectPath TEXT,
    summary TEXT,
    firstPrompt TEXT,
    created TEXT,
    modified TEXT,
    messageCount INTEGER DEFAULT 0,
    slug TEXT,
    aiTitle TEXT,
    fileMtime TEXT,
    runtime TEXT NOT NULL DEFAULT 'claude',
    sessionFile TEXT
  )
`);

  db.exec(`
  CREATE TABLE IF NOT EXISTS cache_meta (
    folder TEXT PRIMARY KEY,
    projectPath TEXT,
    indexMtimeMs REAL
  )
`);

  db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  )
`);
}

export function prepareSessionDefaults(db: Database.Database, freshInstall: boolean): void {
  // No permission mode is saved for Claude: until the user chooses one, it starts as they have it in Claude Code. An
  // install from before keeps what it has: nothing here may write the 'global' row.
  if (freshInstall) {
    const keep = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
    // It is shown every one of the first steps, until they are closed (onboarding.ts).
    keep.run('onboarding', JSON.stringify('new'));
    // Its bypass, if it ever has one, is the user's choice (bypass-notice.ts).
    keep.run('bypassNotice', JSON.stringify('done'));
  }

  // Index for fast folder lookups
  db.exec('CREATE INDEX IF NOT EXISTS idx_session_cache_folder ON session_cache(folder)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_session_cache_slug ON session_cache(slug)');
}

/** A step of an old migration: what it changes may not be there. */
function quietly(db: Database.Database, sql: string): void {
  try {
    db.exec(sql);
  } catch {
    /* an older database has not got it */
  }
}

/** Each migration runs once, in order. Add new migrations to the end. `searchDropped` is told when the search index goes. */
const migrationsOf = (searchDropped: () => void): Array<(db: Database.Database) => void> => [
  // v1: (superseded by v2)
  () => {},
  // v2: Clear session cache to re-index with corrected worktree paths
  (db: Database.Database) => {
    quietly(db, 'DELETE FROM session_cache');
    quietly(db, 'DELETE FROM cache_meta');
    quietly(db, 'DELETE FROM search_map');
    quietly(db, 'DROP TABLE IF EXISTS search_fts');
    searchDropped();
  },
  // v3: Add aiTitle column for AI-generated session titles. Clear cache so a
  // re-index repopulates the column. Also clear session_meta.name entries that
  // were clobbered by AI titles in v0.0.29 (when ai-title was written into the
  // user-name column). We cannot tell with certainty which names came from an
  // AI title vs a manual rename, but the safe heuristic is: drop names whose
  // value matches the JSONL aiTitle on next index. That post-index cleanup is
  // not done here — instead we accept that any pre-fix AI-title pollution
  // remains until the user renames manually, and only future indexes are clean.
  (db: Database.Database) => {
    quietly(db, 'ALTER TABLE session_cache ADD COLUMN aiTitle TEXT');
    quietly(db, 'DELETE FROM session_cache');
    quietly(db, 'DELETE FROM cache_meta');
  },
  // v4: (superseded — fileMtime is added by the schema reconciliation below,
  // keyed on column presence rather than version number)
  () => {},
];

function currentVersion(db: Database.Database): number {
  try {
    const row = db.prepare<[], { value: string }>("SELECT value FROM settings WHERE key = 'db_version'").get();
    return row ? (JSON.parse(row.value) as number) : 0;
  } catch {
    return 0;
  }
}

/** Returns whether the search index was dropped, so it has to be filled again. */
export function runMigrations(db: Database.Database, dbPath: string): boolean {
  let searchFtsRecreated = false;
  migrate(
    db,
    dbPath,
    migrationsOf(() => {
      searchFtsRecreated = true;
    }),
    currentVersion(db),
  );
  return searchFtsRecreated;
}

// --- Schema reconciliation ---
// Version-numbered migrations cannot be trusted to add columns: a DB already
// migrated to a HIGHER version by a build from a parallel branch skips this
// branch's migrations entirely (a db_version-5 DB from the subagent branch
// never ran our v4, so the fileMtime ALTER never happened and every prepare()
// below crashed the app at startup). Required columns are therefore ensured by
// inspecting the actual schema, independent of db_version. Errors here are
// deliberately NOT swallowed: a transient failure (e.g. SQLITE_BUSY) must not
// be recorded as migrated — the next launch simply retries.
export function reconcileSessionCache(db: Database.Database): void {
  const cols = new Set(
    db
      .prepare<[], { name: string }>('PRAGMA table_info(session_cache)')
      .all()
      .map((c) => c.name),
  );
  if (!cols.has('aiTitle')) db.exec('ALTER TABLE session_cache ADD COLUMN aiTitle TEXT');
  if (!cols.has('fileMtime')) {
    db.exec('ALTER TABLE session_cache ADD COLUMN fileMtime TEXT');
    // fileMtime's introduction changed what `modified` means (file mtime →
    // last-message timestamp), so cached values written by pre-fileMtime code
    // are stale. Clear the cache to force a full re-index; without this,
    // dormant folders would keep mtime-based times indefinitely because the
    // folder-level index gate never re-reads them.
    db.exec('DELETE FROM session_cache');
    db.exec('DELETE FROM cache_meta');
  }
  // Which CLI owns a session (`runtime`), and where its transcript actually
  // lives (`sessionFile`).
  //
  // Both already exist in DBs built from a parallel branch, with exactly these
  // semantics — runtime defaulting to 'claude', sessionFile null — so we adopt
  // them rather than adding a second pair that would immediately drift.
  //
  // Neither invalidates the cache. Every row that predates them is a Claude
  // session, which is what the default backfills, and a null sessionFile falls
  // back to the <folder>/<sessionId>.jsonl path Claude has always used (see
  // harnesses/claude.js transcriptPath). Codex needs the column because it
  // names transcripts rollout-<timestamp>-<sessionId>.jsonl, which cannot be
  // reconstructed from the session id alone.
  //
  // The ALTER omits NOT NULL on purpose: the parallel branch's column is
  // nullable, so requiring it here would mean rebuilding the table on DBs that
  // already have data. The default covers inserts, and every read goes through
  // getHarness(), which treats null as Claude.
  if (!cols.has('runtime')) db.exec("ALTER TABLE session_cache ADD COLUMN runtime TEXT DEFAULT 'claude'");
  if (!cols.has('sessionFile')) db.exec('ALTER TABLE session_cache ADD COLUMN sessionFile TEXT');
  // Resume state for Claude's incremental parser. Add by column presence even
  // when a parallel branch already advanced db_version. Existing rows keep
  // their cache/search data and get a full read on their next modification.
  // Raw timestamp bounds are separate from created/modified, whose fallback
  // to file times must not become an accumulator value on a later append.
  // headTexts/tailTexts: the first and last texts of the conversation, as JSON
  // (message-windows.js), for the overview's search in messages.
  for (const col of ['customTitle TEXT', 'textContent TEXT', 'headHash TEXT', 'indexedBytes INTEGER DEFAULT 0', 'firstTimestamp TEXT', 'lastTimestamp TEXT', 'headTexts TEXT', 'tailTexts TEXT']) {
    if (!cols.has(col.slice(0, col.indexOf(' ')))) db.exec(`ALTER TABLE session_cache ADD COLUMN ${col}`);
  }
}

/** Caches written by an earlier version that have to be read once more. */
export function rereadOnce(db: Database.Database): void {
  // Both are immediate: they read before they write, and the indexing worker comes here too as it starts.
  // Re-read Codex timestamps once after switching from any-record activity to
  // conversation activity. Invalidate both gates without deleting session data.
  db.transaction(() => {
    const key = 'codex_message_timestamps_v1';
    if (db.prepare<[string], { value: string }>('SELECT value FROM settings WHERE key = ?').get(key)) return;
    db.exec("UPDATE session_cache SET fileMtime = NULL WHERE runtime = 'codex'");
    db.exec("DELETE FROM cache_meta WHERE folder LIKE 'codex/%'");
    db.prepare<[string, string]>('INSERT INTO settings (key, value) VALUES (?, ?)').run(key, 'true');
  }).immediate();

  // Read once more, from the start, every transcript cached before its message
  // windows existed. Only those rows and their folders lose their gates; their
  // data stays until the indexer replaces it, and a pass the app does not finish
  // is taken up by the next one.
  db.transaction(() => {
    const key = 'session_message_windows_v1';
    if (db.prepare<[string], { value: string }>('SELECT value FROM settings WHERE key = ?').get(key)) return;
    db.exec('UPDATE cache_meta SET indexMtimeMs = 0 WHERE folder IN (SELECT folder FROM session_cache WHERE headTexts IS NULL)');
    db.exec('UPDATE session_cache SET fileMtime = NULL WHERE headTexts IS NULL');
    db.prepare<[string, string]>('INSERT INTO settings (key, value) VALUES (?, ?)').run(key, 'true');
  }).immediate();
}
