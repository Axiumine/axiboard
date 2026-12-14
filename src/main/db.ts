// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import * as starTints from '../../shared/src/star-tints';
import type { PlanDocRevisionRow, PlanDocRow, PlanEntryPatch, PlanEntryRow, PlanImportInput, PlanImportRow } from './plan-types';

/** A value SQLite can store; `undefined` is what a caller leaves out of an optional field. */
type SqlValue = string | number | bigint | Buffer | null;
type Bind = SqlValue | undefined;

interface SessionMetaRow {
  sessionId: string;
  name: string | null;
  starred: number | null;
  archived: number | null;
  projectId: string | null;
  trackId: string | null;
  formerTrackName: string | null;
  scheduleId: string | null;
  scheduledAt: string | null;
  starTint: number | null;
  pinRank: number | null;
  launchedBy: string | null;
  squadId: string | null;
  squadName: string | null;
  controlTokenHash: string | null;
  opencodeText: number | null;
}

interface SessionCacheRow {
  sessionId: string;
  folder: string;
  projectPath: string | null;
  summary: string | null;
  firstPrompt: string | null;
  created: string | null;
  modified: string | null;
  messageCount: number | null;
  slug: string | null;
  aiTitle: string | null;
  fileMtime: string | null;
  runtime: string;
  sessionFile: string | null;
  customTitle: string | null;
  textContent: string | null;
  headHash: string | null;
  indexedBytes: number | null;
  firstTimestamp: string | null;
  lastTimestamp: string | null;
  headTexts: string | null;
  tailTexts: string | null;
}

type SessionCacheListRow = Pick<SessionCacheRow,
  'sessionId' | 'folder' | 'projectPath' | 'summary' | 'firstPrompt' | 'created' | 'modified' |
  'messageCount' | 'slug' | 'aiTitle' | 'fileMtime' | 'runtime' | 'sessionFile'>;

type SessionCacheFolderRow = Pick<SessionCacheRow, 'sessionId' | 'fileMtime' | 'indexedBytes'>;

interface SlugSessionRow {
  slug: string;
  sessionId: string;
  projectPath: string | null;
  created: string | null;
  modified: string | null;
  projectId: string | null;
  archived: number | null;
}

interface MessageWindowRow {
  sessionId: string;
  headTexts: string | null;
  tailTexts: string | null;
}

interface CacheMetaRow {
  folder: string;
  projectPath: string | null;
  indexMtimeMs: number | null;
}

interface SearchMapRow {
  rowid: number;
  folder: string | null;
}

interface SearchHitRow {
  id: string;
  snippet: string;
}

interface ProjectRow {
  id: string;
  name: string;
  slug: string;
  root: string;
  status: string;
  sharedBranch: number;
  branchName: string | null;
  created: string;
  modified: string;
  defaultCwd: string | null;
  claudeConfigDir: string | null;
  snoozedUntil: string | null;
  snoozedAt: string | null;
  starred: number | null;
  starRank: number | null;
  lspServers: string | null;
  icon: string | null;
  /** Where its plan is: 'files' until plan-migration.ts moved it, then 'db'. */
  planStore: string | null;
}

interface ProjectFolderRow {
  projectId: string;
  path: string;
  mode: string;
  sourcePath: string | null;
  branch: string | null;
  sortOrder: number;
}

interface TrackRow {
  id: string;
  projectId: string;
  name: string;
  cwd: string | null;
  cli: string | null;
  status: string;
  sortOrder: number;
  created: string;
}

interface ScheduleRow {
  id: string;
  name: string;
  projectId: string | null;
  trackId: string | null;
  cwd: string | null;
  prompt: string;
  every: string;
  atHour: number | null;
  atMinute: number | null;
  weekday: number | null;
  cron: string | null;
  cli: string | null;
  enabled: number;
  catchUp: number;
  sourceFile: string | null;
  lastRunAt: string | null;
  lastSessionId: string | null;
  created: string;
  sessionConfig: string | null;
}

/** A schedule as callers see it: the stored JSON of sessionConfig parsed. */
type Schedule = Omit<ScheduleRow, 'sessionConfig'> & { sessionConfig: Record<string, unknown> };

interface PlanLinkRow {
  id: number;
  projectId: string;
  file: string;
  itemText: string;
  sessionId: string;
  kind: string;
  at: string;
  /** The phase, item or todo (plan_entries.id); null for a link made while the plan was in files. */
  entryId: string | null;
}

interface CachedSessionInput {
  sessionId: string;
  folder: string;
  projectPath?: string | null;
  summary?: string | null;
  firstPrompt?: string | null;
  created?: string | null;
  modified?: string | null;
  messageCount?: number | null;
  slug?: string | null;
  aiTitle?: string | null;
  fileMtime?: string | null;
  runtime?: string | null;
  sessionFile?: string | null;
  customTitle?: string | null;
  textContent?: string | null;
  headHash?: string | null;
  indexedBytes?: number | null;
  firstTimestamp?: string | null;
  lastTimestamp?: string | null;
  headTexts?: string | null;
  tailTexts?: string | null;
}

interface SearchEntryInput {
  id: string;
  type: string;
  folder?: string | null;
  title?: string | null;
  body?: string | null;
}

interface ProjectInput {
  id: string;
  name: string;
  slug: string;
  root: string;
  status?: string | null;
  sharedBranch?: boolean | null;
  branchName?: string | null;
  created: string;
  modified: string;
}

interface ProjectFolderInput {
  projectId: string;
  path: string;
  mode?: string | null;
  sourcePath?: string | null;
  branch?: string | null;
  sortOrder?: number | null;
}

interface TrackInput {
  id: string;
  projectId: string;
  name: string;
  cwd?: string | null;
  cli?: string | null;
  status?: string | null;
  sortOrder?: number | null;
  created: string;
}

interface ScheduleInput {
  id: string;
  name: string;
  projectId?: string | null;
  trackId?: string | null;
  cwd?: string | null;
  prompt: string;
  every: string;
  atHour?: number | null;
  atMinute?: number | null;
  weekday?: number | null;
  cron?: string | null;
  cli?: string | null;
  enabled?: boolean | null;
  catchUp?: boolean | null;
  sourceFile?: string | null;
  lastRunAt?: string | null;
  lastSessionId?: string | null;
  created: string;
  sessionConfig?: unknown;
}

interface PlanLinkInput {
  projectId: string;
  file: string;
  itemText: string;
  sessionId: string;
  kind: string;
  at?: string | null;
  entryId?: string | null;
}

interface SessionLaunchInput {
  launchedBy?: string | null;
  squadId?: string | null;
  squadName?: string | null;
}

// AXIBOARD_DATA_DIR overrides the data dir so a dev/test instance can run
// alongside the installed app without sharing its DB (main.js also isolates
// Electron userData / the single-instance lock off the same variable).
const DATA_DIR = process.env.AXIBOARD_DATA_DIR
  ? path.resolve(process.env.AXIBOARD_DATA_DIR)
  : path.join(os.homedir(), '.axiboard');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'axiboard.db');

// Asked before the database is opened, which creates the file.
const freshInstall = !fs.existsSync(DB_PATH);
const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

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

// A new install starts Claude in bypass mode. It is saved as the user's own
// choice, not as the app's default: an install from before keeps its mode.
if (freshInstall) {
  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)')
    .run('global', JSON.stringify({ permissionMode: 'bypassPermissions' }));
}

// Index for fast folder lookups
db.exec('CREATE INDEX IF NOT EXISTS idx_session_cache_folder ON session_cache(folder)');
db.exec('CREATE INDEX IF NOT EXISTS idx_session_cache_slug ON session_cache(slug)');

// --- Migrations ---
// Each migration runs once, in order. Add new migrations to the end.
let searchFtsRecreated = false;
const migrations: Array<(db: Database.Database) => void> = [
  // v1: (superseded by v2)
  () => {},
  // v2: Clear session cache to re-index with corrected worktree paths
  (db: Database.Database) => {
    try { db.exec('DELETE FROM session_cache'); } catch {}
    try { db.exec('DELETE FROM cache_meta'); } catch {}
    try { db.exec('DELETE FROM search_map'); } catch {}
    try { db.exec('DROP TABLE IF EXISTS search_fts'); } catch {}
    searchFtsRecreated = true;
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
    try { db.exec('ALTER TABLE session_cache ADD COLUMN aiTitle TEXT'); } catch {}
    try { db.exec('DELETE FROM session_cache'); } catch {}
    try { db.exec('DELETE FROM cache_meta'); } catch {}
  },
  // v4: (superseded — fileMtime is added by the schema reconciliation below,
  // keyed on column presence rather than version number)
  () => {},
];

const currentDbVersion: number = (() => {
  try {
    const row = db.prepare<[], { value: string }>("SELECT value FROM settings WHERE key = 'db_version'").get();
    return row ? JSON.parse(row.value) as number : 0;
  } catch { return 0; }
})();

for (let i = currentDbVersion; i < migrations.length; i++) {
  migrations[i](db);
}
if (migrations.length > currentDbVersion) {
  db.prepare<[string]>("INSERT OR REPLACE INTO settings (key, value) VALUES ('db_version', ?)").run(JSON.stringify(migrations.length));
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
{
  const cols = new Set(db.prepare<[], { name: string }>('PRAGMA table_info(session_cache)').all().map(c => c.name));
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
  for (const col of [
    'customTitle TEXT', 'textContent TEXT', 'headHash TEXT',
    'indexedBytes INTEGER DEFAULT 0', 'firstTimestamp TEXT', 'lastTimestamp TEXT',
    'headTexts TEXT', 'tailTexts TEXT',
  ]) {
    if (!cols.has(col.split(' ')[0])) db.exec(`ALTER TABLE session_cache ADD COLUMN ${col}`);
  }
}

// Re-read Codex timestamps once after switching from any-record activity to
// conversation activity. Invalidate both gates without deleting session data.
db.transaction(() => {
  const key = 'codex_message_timestamps_v1';
  if (db.prepare<[string], { value: string }>('SELECT value FROM settings WHERE key = ?').get(key)) return;
  db.exec("UPDATE session_cache SET fileMtime = NULL WHERE runtime = 'codex'");
  db.exec("DELETE FROM cache_meta WHERE folder LIKE 'codex/%'");
  db.prepare<[string, string]>('INSERT INTO settings (key, value) VALUES (?, ?)').run(key, 'true');
})();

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
})();

// --- Projects ---
// A project is a piece of work with a folder on disk (`root`). It attaches
// zero or more folders (the cwds sessions run in) and, later, tracks. Sessions
// are assigned through session_meta.projectId / trackId. These live in their
// own tables, never under the `project:<path>` settings key, because hiding a
// folder deletes that key (see remove-project in main.js).
//
// Same rule as above: tables and columns are ensured by inspecting the schema,
// not by db_version, so a DB touched by a parallel branch still gets them.
db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    root TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    sharedBranch INTEGER NOT NULL DEFAULT 1,
    branchName TEXT,
    created TEXT NOT NULL,
    modified TEXT NOT NULL
  )
`);
db.exec(`
  CREATE TABLE IF NOT EXISTS project_folders (
    projectId TEXT NOT NULL,
    path TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'in-place',
    sourcePath TEXT,
    branch TEXT,
    sortOrder INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (projectId, path)
  )
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_project_folders_path ON project_folders(path)');
db.exec(`
  CREATE TABLE IF NOT EXISTS tracks (
    id TEXT PRIMARY KEY,
    projectId TEXT NOT NULL,
    name TEXT NOT NULL,
    cwd TEXT,
    cli TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    sortOrder INTEGER NOT NULL DEFAULT 0,
    created TEXT NOT NULL
  )
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_tracks_project ON tracks(projectId)');
// A scheduled task: a saved prompt plus a time. It lives in exactly one place,
// decided by projectId — set, it is listed in the project view under trackId
// (null = General) and runs in the track's cwd; null, it is a folder schedule
// listed on the Sessions tab under `cwd`. Timing is stored as fields
// (`every`, atHour, atMinute, weekday); `every = 'cron'` keeps a raw cron
// string only for schedules imported from the old schedule-*.md files.
db.exec(`
  CREATE TABLE IF NOT EXISTS schedules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    projectId TEXT,
    trackId TEXT,
    cwd TEXT,
    prompt TEXT NOT NULL,
    every TEXT NOT NULL,
    atHour INTEGER,
    atMinute INTEGER,
    weekday INTEGER,
    cron TEXT,
    cli TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    catchUp INTEGER NOT NULL DEFAULT 0,
    sourceFile TEXT,
    lastRunAt TEXT,
    lastSessionId TEXT,
    created TEXT NOT NULL
  )
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_schedules_project ON schedules(projectId)');
{
  const cols = new Set(db.prepare<[], { name: string }>('PRAGMA table_info(schedules)').all().map(c => c.name));
  if (!cols.has('sessionConfig')) db.exec('ALTER TABLE schedules ADD COLUMN sessionConfig TEXT');
}
// Record successful imports separately from schedule rows: deleting an
// imported task must not make its source file eligible for import again.
db.exec(`
  CREATE TABLE IF NOT EXISTS legacy_schedule_imports (
    sourceFile TEXT PRIMARY KEY,
    importedAt TEXT NOT NULL
  )
`);
// Adopt rows from builds that only stored a global import-completed flag.
// That flag cannot tell us which files an incomplete scan missed.
db.exec(`
  INSERT OR IGNORE INTO legacy_schedule_imports (sourceFile, importedAt)
  SELECT sourceFile, created FROM schedules WHERE sourceFile IS NOT NULL AND sourceFile != ''
`);
{
  const cols = new Set(db.prepare<[], { name: string }>('PRAGMA table_info(session_meta)').all().map(c => c.name));
  if (!cols.has('projectId')) db.exec('ALTER TABLE session_meta ADD COLUMN projectId TEXT');
  if (!cols.has('trackId')) db.exec('ALTER TABLE session_meta ADD COLUMN trackId TEXT');
  if (!cols.has('formerTrackName')) db.exec('ALTER TABLE session_meta ADD COLUMN formerTrackName TEXT');
  // Which schedule started the session, and when it fired. Read by the
  // session row's clock chip; nothing else depends on it.
  if (!cols.has('scheduleId')) db.exec('ALTER TABLE session_meta ADD COLUMN scheduleId TEXT');
  if (!cols.has('scheduledAt')) db.exec('ALTER TABLE session_meta ADD COLUMN scheduledAt TEXT');
  // The color of a pinned session's star (an index into star-tints.js), so
  // several pinned sessions tell apart. Null while not pinned.
  if (!cols.has('starTint')) db.exec('ALTER TABLE session_meta ADD COLUMN starTint INTEGER');
  // A pinned session's place among its project's pinned ones, from a drag
  // (pinned-order.js). Null until the first drag, and again once unpinned.
  if (!cols.has('pinRank')) db.exec('ALTER TABLE session_meta ADD COLUMN pinRank INTEGER');
  // The session that launched this one, and the squad it was launched into
  // (session-control.js). controlTokenHash is the hash of the secret the
  // session's tools authenticate with; the secret itself is never stored, and
  // the hash never leaves the main process.
  if (!cols.has('launchedBy')) db.exec('ALTER TABLE session_meta ADD COLUMN launchedBy TEXT');
  if (!cols.has('squadId')) db.exec('ALTER TABLE session_meta ADD COLUMN squadId TEXT');
  if (!cols.has('squadName')) db.exec('ALTER TABLE session_meta ADD COLUMN squadName TEXT');
  if (!cols.has('controlTokenHash')) db.exec('ALTER TABLE session_meta ADD COLUMN controlTokenHash TEXT');
  // 1 while an OpenCode session has Axiboard's instructions in OpenCode
  // (opencode-tools.js): only such a session is asked to drop them when it is
  // resumed with the tools off. Keyed by OpenCode's own id.
  if (!cols.has('opencodeText')) db.exec('ALTER TABLE session_meta ADD COLUMN opencodeText INTEGER');
}
{
  // Sessions pinned before tints existed, or by an older Axiboard sharing
  // this database, get theirs here, each one different while the palette lasts.
  const untinted = db.prepare<[], { sessionId: string }>('SELECT sessionId FROM session_meta WHERE starred = 1 AND starTint IS NULL ORDER BY sessionId').all();
  if (untinted.length) {
    const used = db.prepare<[], { starTint: number }>('SELECT starTint FROM session_meta WHERE starred = 1 AND starTint IS NOT NULL').all().map(r => r.starTint);
    const setTint = db.prepare<[number, string]>('UPDATE session_meta SET starTint = ? WHERE sessionId = ?');
    db.transaction(() => {
      for (const { sessionId } of untinted) {
        const tint = starTints.pickStarTint(used);
        used.push(tint);
        setTint.run(tint, sessionId);
      }
    })();
  }
}
{
  // Where a project's sessions start by default (null = the project folder).
  // Tracks inherit it unless they set their own cwd.
  const cols = new Set(db.prepare<[], { name: string }>('PRAGMA table_info(projects)').all().map(c => c.name));
  if (!cols.has('defaultCwd')) db.exec('ALTER TABLE projects ADD COLUMN defaultCwd TEXT');
  // Snooze is an overlay on an active project: the row keeps status 'active'
  // and is hidden from the list while snoozedUntil is in the future. Nothing
  // clears the columns at wake time; a past snoozedUntil simply no longer
  // counts, so the renderer decides from the timestamp alone.
  if (!cols.has('snoozedUntil')) db.exec('ALTER TABLE projects ADD COLUMN snoozedUntil TEXT');
  if (!cols.has('snoozedAt')) db.exec('ALTER TABLE projects ADD COLUMN snoozedAt TEXT');
  // A starred project sits above the others in the sidebar, as a starred session does.
  if (!cols.has('starred')) db.exec('ALTER TABLE projects ADD COLUMN starred INTEGER DEFAULT 0');
  // Its place in the Starred section, from a drag (pinned-order.js); null until then.
  if (!cols.has('starRank')) db.exec('ALTER TABLE projects ADD COLUMN starRank INTEGER');
  // The editor's language servers for the project, as JSON (lsp/project-servers.js):
  // { enabled: { [serverId]: bool }, found: { [serverId]: { files, extensions } }, scanned: [folders] }.
  if (!cols.has('lspServers')) db.exec('ALTER TABLE projects ADD COLUMN lspServers TEXT');
  // The version of the project's picture (project-icons.js), null while it shows initials.
  if (!cols.has('icon')) db.exec('ALTER TABLE projects ADD COLUMN icon TEXT');
  // The Claude account of its sessions (claude-accounts.ts): 'default' or a folder; null leaves it to local.sh and the shell.
  if (!cols.has('claudeConfigDir')) db.exec('ALTER TABLE projects ADD COLUMN claudeConfigDir TEXT');
}
// Which session started or finished a plan phase or a todo. Items are matched
// by their text, not their line, so editing the file above an item does not
// orphan its history.
db.exec(`
  CREATE TABLE IF NOT EXISTS plan_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projectId TEXT NOT NULL,
    file TEXT NOT NULL,
    itemText TEXT NOT NULL,
    sessionId TEXT NOT NULL,
    kind TEXT NOT NULL,
    at TEXT NOT NULL
  )
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_plan_links_project ON plan_links(projectId)');
{
  const cols = new Set(db.prepare<[], { name: string }>('PRAGMA table_info(plan_links)').all().map(c => c.name));
  // The entry a link is about, once the plan is in the database (plan-store.ts).
  if (!cols.has('entryId')) db.exec('ALTER TABLE plan_links ADD COLUMN entryId TEXT');
}

// --- The plan of a project (plan-store.ts) ---
// Before 1.5 a project's plan was three files in its folder: plan.md (the
// text), plan-tracker.md (the phases and their items) and todos.md. Sessions
// that edited them at once could lose each other's changes. Now they are rows,
// each change one transaction; plan-migration.ts moves a project's files here
// once, with a backup, and projects.planStore says whether it did.
{
  const cols = new Set(db.prepare<[], { name: string }>('PRAGMA table_info(projects)').all().map(c => c.name));
  // 'files' until its plan is moved; every project that existed before starts so.
  if (!cols.has('planStore')) db.exec("ALTER TABLE projects ADD COLUMN planStore TEXT DEFAULT 'files'");
}
db.exec(`
  CREATE TABLE IF NOT EXISTS plan_docs (
    projectId TEXT PRIMARY KEY,
    body TEXT NOT NULL DEFAULT '',
    revision INTEGER NOT NULL DEFAULT 0,
    updatedAt TEXT,
    updatedBy TEXT
  )
`);
// The last versions of each plan's text (PLAN_REVISIONS_KEPT), to go back to one.
db.exec(`
  CREATE TABLE IF NOT EXISTS plan_doc_revisions (
    projectId TEXT NOT NULL,
    revision INTEGER NOT NULL,
    body TEXT NOT NULL,
    at TEXT NOT NULL,
    by TEXT,
    PRIMARY KEY (projectId, revision)
  )
`);
db.exec(`
  CREATE TABLE IF NOT EXISTS plan_entries (
    id TEXT PRIMARY KEY,
    projectId TEXT NOT NULL,
    kind TEXT NOT NULL,
    phaseId TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    text TEXT NOT NULL,
    done INTEGER,
    createdAt TEXT NOT NULL,
    createdBy TEXT,
    updatedAt TEXT NOT NULL,
    updatedBy TEXT,
    deletedAt TEXT,
    archivedAt TEXT
  )
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_plan_entries_project ON plan_entries(projectId)');
{
  const cols = new Set(db.prepare<[], { name: string }>('PRAGMA table_info(plan_entries)').all().map(c => c.name));
  // 1.6 and 1.7 had no archive: what was done there goes into it, once, with the
  // column (one transaction, or a crash in between would leave it all active).
  // Done is plan-store.ts phaseDone: ticked, or no tick of its own and every item ticked.
  if (!cols.has('archivedAt')) {
    db.transaction(() => {
      db.exec('ALTER TABLE plan_entries ADD COLUMN archivedAt TEXT');
      db.exec(`
        UPDATE plan_entries SET archivedAt = updatedAt
        WHERE deletedAt IS NULL AND (
          (kind IN ('todo', 'phase') AND done = 1)
          OR (kind = 'phase' AND done IS NULL AND id IN (
            SELECT phaseId FROM plan_entries WHERE kind = 'item' AND deletedAt IS NULL
            GROUP BY phaseId HAVING MIN(COALESCE(done, 0)) = 1
          ))
        )
      `);
    })();
  }
}
// Every plan file read into the database, with its whole text: a second
// backup besides the copy in the project folder.
db.exec(`
  CREATE TABLE IF NOT EXISTS plan_imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projectId TEXT NOT NULL,
    file TEXT NOT NULL,
    kind TEXT NOT NULL,
    importedAt TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    content TEXT NOT NULL,
    backupPath TEXT,
    revision INTEGER
  )
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_plan_imports_project ON plan_imports(projectId)');
const PLAN_REVISIONS_KEPT = 50;

// --- FTS5 full-text search ---
db.exec(`
  CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
    title, body, tokenize='trigram case_sensitive 0'
  )
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS search_map (
    rowid INTEGER PRIMARY KEY,
    id TEXT NOT NULL,
    type TEXT NOT NULL,
    folder TEXT
  )
`);

db.exec('CREATE INDEX IF NOT EXISTS idx_search_map_type_id ON search_map(type, id)');

const stmts = {
  get: db.prepare<[string], SessionMetaRow>('SELECT * FROM session_meta WHERE sessionId = ?'),
  getAll: db.prepare<[], SessionMetaRow>('SELECT * FROM session_meta'),
  upsertName: db.prepare<[string, string | null]>(`
    INSERT INTO session_meta (sessionId, name) VALUES (?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET name = excluded.name
  `),
  // A pin takes the tint given; an unpin drops its tint, so the next pin draws
  // again. Either way the session loses its place in the pinned order: pinned
  // again, it comes after the ordered ones.
  upsertStar: db.prepare<{ sessionId: string; tint: number }>(`
    INSERT INTO session_meta (sessionId, starred, starTint) VALUES (@sessionId, 1, @tint)
    ON CONFLICT(sessionId) DO UPDATE SET
      starred = CASE WHEN starred = 1 THEN 0 ELSE 1 END,
      starTint = CASE WHEN starred = 1 THEN NULL ELSE @tint END,
      pinRank = NULL
  `),
  setPinRank: db.prepare<[number, string]>('UPDATE session_meta SET pinRank = ? WHERE sessionId = ? AND starred = 1'),
  starTints: db.prepare<[string], { starTint: number }>('SELECT starTint FROM session_meta WHERE starred = 1 AND starTint IS NOT NULL AND sessionId != ?'),
  upsertArchived: db.prepare<[string, number]>(`
    INSERT INTO session_meta (sessionId, archived) VALUES (?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET archived = excluded.archived
  `),
  // Session cache statements
  cacheCount: db.prepare<[], { cnt: number }>('SELECT COUNT(*) as cnt FROM session_cache'),
  // Frequent sidebar/title refreshes do not need the potentially large search
  // text or parser state. Keep the harness and transcript-location fields.
  cacheGetAll: db.prepare<[], SessionCacheListRow>(`
    SELECT sessionId, folder, projectPath, summary, firstPrompt, created, modified,
           messageCount, slug, aiTitle, fileMtime, runtime, sessionFile
    FROM session_cache
  `),
  cacheUpsert: db.prepare<Bind[]>(`
    INSERT INTO session_cache (sessionId, folder, projectPath, summary, firstPrompt, created, modified, messageCount, slug, aiTitle, fileMtime, runtime, sessionFile, customTitle, textContent, headHash, indexedBytes, firstTimestamp, lastTimestamp, headTexts, tailTexts)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET
      folder = excluded.folder, projectPath = excluded.projectPath,
      summary = excluded.summary, firstPrompt = excluded.firstPrompt,
      created = excluded.created, modified = excluded.modified,
      messageCount = excluded.messageCount, slug = excluded.slug,
      aiTitle = excluded.aiTitle, fileMtime = excluded.fileMtime,
      runtime = excluded.runtime, sessionFile = excluded.sessionFile,
      customTitle = excluded.customTitle, textContent = excluded.textContent,
      headHash = excluded.headHash, indexedBytes = excluded.indexedBytes,
      firstTimestamp = excluded.firstTimestamp, lastTimestamp = excluded.lastTimestamp,
      headTexts = excluded.headTexts, tailTexts = excluded.tailTexts
  `),
  // Every Claude session with a slug, for linking plan-mode plans (named
  // <slug>.md) to their session, folder and project (plans-source.js).
  cacheGetSlugSessions: db.prepare<[], SlugSessionRow>(`
    SELECT c.slug, c.sessionId, c.projectPath, c.created, c.modified, m.projectId, m.archived
    FROM session_cache c LEFT JOIN session_meta m ON m.sessionId = c.sessionId
    WHERE c.slug IS NOT NULL AND c.slug != ''
  `),
  cacheGetByFolder: db.prepare<[string], SessionCacheFolderRow>('SELECT sessionId, fileMtime, indexedBytes FROM session_cache WHERE folder = ?'),
  cacheGetSession: db.prepare<[string], SessionCacheRow>('SELECT * FROM session_cache WHERE sessionId = ?'),
  // What search in messages reads (message-windows.js): every row, or the rows asked for.
  cacheGetMessageWindows: db.prepare<[], MessageWindowRow>('SELECT sessionId, headTexts, tailTexts FROM session_cache'),
  cacheGetMessageWindowsOf: db.prepare<[string], MessageWindowRow>(`
    SELECT sessionId, headTexts, tailTexts FROM session_cache
    WHERE sessionId IN (SELECT value FROM json_each(?))
  `),
  // Cached sessions with no search document, which the index cannot find.
  cacheGetUnindexedIds: db.prepare<[], { sessionId: string }>(`
    SELECT sessionId FROM session_cache
    WHERE sessionId NOT IN (SELECT id FROM search_map WHERE type = 'session')
  `),
  cacheUpdateAiTitle: db.prepare<[string | null, string, string]>('UPDATE session_cache SET aiTitle = ? WHERE sessionId = ? AND runtime = ?'),
  cacheDeleteSession: db.prepare<[string]>('DELETE FROM session_cache WHERE sessionId = ?'),
  cacheDeleteFolder: db.prepare<[string]>('DELETE FROM session_cache WHERE folder = ?'),
  // Cache meta statements
  metaGet: db.prepare<[string], CacheMetaRow>('SELECT * FROM cache_meta WHERE folder = ?'),
  metaGetAll: db.prepare<[], CacheMetaRow>('SELECT * FROM cache_meta'),
  metaUpsert: db.prepare<[string, string | null, number | null]>(`
    INSERT INTO cache_meta (folder, projectPath, indexMtimeMs)
    VALUES (?, ?, ?)
    ON CONFLICT(folder) DO UPDATE SET
      projectPath = excluded.projectPath, indexMtimeMs = excluded.indexMtimeMs
  `),
  metaDelete: db.prepare<[string]>('DELETE FROM cache_meta WHERE folder = ?'),
  // FTS search statements
  searchDeleteBySession: db.prepare<[string]>('DELETE FROM search_fts WHERE rowid IN (SELECT rowid FROM search_map WHERE type = \'session\' AND id = ?)'),
  searchMapDeleteBySession: db.prepare<[string]>('DELETE FROM search_map WHERE type = \'session\' AND id = ?'),
  searchDeleteByFolder: db.prepare<[string]>('DELETE FROM search_fts WHERE rowid IN (SELECT rowid FROM search_map WHERE type = \'session\' AND folder = ?)'),
  searchMapDeleteByFolder: db.prepare<[string]>('DELETE FROM search_map WHERE type = \'session\' AND folder = ?'),
  searchDeleteByType: db.prepare<[string]>('DELETE FROM search_fts WHERE rowid IN (SELECT rowid FROM search_map WHERE type = ?)'),
  searchMapDeleteByType: db.prepare<[string]>('DELETE FROM search_map WHERE type = ?'),
  searchInsertFts: db.prepare<[number | bigint, string, string]>('INSERT OR REPLACE INTO search_fts(rowid, title, body) VALUES (?, ?, ?)'),
  searchInsertMap: db.prepare<[string, string, string | null]>('INSERT OR REPLACE INTO search_map(id, type, folder) VALUES (?, ?, ?)'),
  searchMapLookup: db.prepare<[string, string], SearchMapRow>('SELECT rowid, folder FROM search_map WHERE id = ? AND type = ?'),
  searchContentMatches: db.prepare<[number, string, string], Record<string, number>>('SELECT 1 FROM search_fts WHERE rowid = ? AND title = ? AND body = ?'),
  searchUpdateTitle: db.prepare<[string, string, string]>('UPDATE search_fts SET title = ? WHERE rowid = (SELECT rowid FROM search_map WHERE id = ? AND type = ?)'),
  searchDeleteByRowid: db.prepare<[number]>('DELETE FROM search_fts WHERE rowid = ?'),
  searchMapDeleteByRowid: db.prepare<[number]>('DELETE FROM search_map WHERE rowid = ?'),
  // Settings statements
  settingsGet: db.prepare<[string], { value: string }>('SELECT value FROM settings WHERE key = ?'),
  settingsUpsert: db.prepare<[string, string]>(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `),
  settingsDelete: db.prepare<[string]>('DELETE FROM settings WHERE key = ?'),
  searchQuery: db.prepare<[string, string, string | null, string | null, number], SearchHitRow>(`
    SELECT search_map.id, snippet(search_fts, 1, '<mark>', '</mark>', '...', 40) as snippet
    FROM search_fts
    JOIN search_map ON search_fts.rowid = search_map.rowid
    WHERE search_map.type = ? AND search_fts MATCH ?
      AND (? IS NULL OR search_map.id IN (SELECT value FROM json_each(?)))
    ORDER BY rank
    LIMIT ?
  `),
  searchSessionIds: db.prepare<[string, string], { id: string }>(`
    SELECT search_map.id
    FROM search_map
    CROSS JOIN search_fts ON search_fts.rowid = search_map.rowid
    WHERE search_map.type = 'session'
      AND search_map.id IN (SELECT value FROM json_each(?))
      AND search_fts MATCH ?
  `),
  // Every cached session whose messages hold a text, without the 50-row limit
  // of searchQuery: the same sessions First and Last look at. CROSS JOIN keeps
  // the index lookup outermost, run once rather than once per cached session.
  searchSessionBodyIds: db.prepare<[string], { id: string }>(`
    SELECT DISTINCT search_map.id
    FROM search_fts
    CROSS JOIN search_map ON search_map.rowid = search_fts.rowid
    WHERE search_fts MATCH ? AND search_map.type = 'session'
      AND search_map.id IN (SELECT sessionId FROM session_cache)
  `),
  // Project statements
  projectList: db.prepare<[], ProjectRow>('SELECT * FROM projects ORDER BY created'),
  projectGet: db.prepare<[string], ProjectRow>('SELECT * FROM projects WHERE id = ?'),
  projectGetBySlug: db.prepare<[string], ProjectRow>('SELECT * FROM projects WHERE slug = ?'),
  projectInsert: db.prepare<[string, string, string, string, string, number, string | null, string, string]>(`
    INSERT INTO projects (id, name, slug, root, status, sharedBranch, branchName, created, modified)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
  projectDelete: db.prepare<[string]>('DELETE FROM projects WHERE id = ?'),
  projectFoldersList: db.prepare<[string], ProjectFolderRow>('SELECT * FROM project_folders WHERE projectId = ? ORDER BY sortOrder, path'),
  projectFoldersListAll: db.prepare<[], ProjectFolderRow>('SELECT * FROM project_folders ORDER BY projectId, sortOrder, path'),
  projectFolderUpsert: db.prepare<[string, string, string, string | null, string | null, number]>(`
    INSERT INTO project_folders (projectId, path, mode, sourcePath, branch, sortOrder)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(projectId, path) DO UPDATE SET
      mode = excluded.mode, sourcePath = excluded.sourcePath,
      branch = excluded.branch, sortOrder = excluded.sortOrder
  `),
  projectFolderDelete: db.prepare<[string, string]>('DELETE FROM project_folders WHERE projectId = ? AND path = ?'),
  projectFoldersDeleteByProject: db.prepare<[string]>('DELETE FROM project_folders WHERE projectId = ?'),
  tracksList: db.prepare<[string], TrackRow>('SELECT * FROM tracks WHERE projectId = ? ORDER BY sortOrder, created'),
  tracksListAll: db.prepare<[], TrackRow>('SELECT * FROM tracks ORDER BY projectId, sortOrder, created'),
  trackGet: db.prepare<[string], TrackRow>('SELECT * FROM tracks WHERE id = ?'),
  trackInsert: db.prepare<[string, string, string, string | null, string | null, string, number, string]>(`
    INSERT INTO tracks (id, projectId, name, cwd, cli, status, sortOrder, created)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `),
  trackDelete: db.prepare<[string]>('DELETE FROM tracks WHERE id = ?'),
  tracksDeleteByProject: db.prepare<[string]>('DELETE FROM tracks WHERE projectId = ?'),
  schedulesListAll: db.prepare<[], ScheduleRow>('SELECT * FROM schedules ORDER BY created'),
  schedulesListByProject: db.prepare<[string], ScheduleRow>('SELECT * FROM schedules WHERE projectId = ? ORDER BY created'),
  scheduleGet: db.prepare<[string], ScheduleRow>('SELECT * FROM schedules WHERE id = ?'),
  scheduleInsert: db.prepare<Bind[]>(`
    INSERT INTO schedules (id, name, projectId, trackId, cwd, prompt, every, atHour, atMinute, weekday, cron, cli, enabled, catchUp, sourceFile, lastRunAt, lastSessionId, created, sessionConfig)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
  scheduleDelete: db.prepare<[string]>('DELETE FROM schedules WHERE id = ?'),
  scheduleImportList: db.prepare<[], { sourceFile: string }>('SELECT sourceFile FROM legacy_schedule_imports'),
  scheduleImportRecord: db.prepare<[string, string]>('INSERT OR IGNORE INTO legacy_schedule_imports (sourceFile, importedAt) VALUES (?, ?)'),
  schedulesDeleteByProject: db.prepare<[string]>('DELETE FROM schedules WHERE projectId = ?'),
  schedulesClearTrack: db.prepare<[string]>('UPDATE schedules SET trackId = NULL WHERE trackId = ?'),
  scheduleRekeySession: db.prepare<[string, string]>('UPDATE schedules SET lastSessionId = ? WHERE lastSessionId = ?'),
  scheduleLinkSet: db.prepare<[string, string | null, string | null]>(`
    INSERT INTO session_meta (sessionId, scheduleId, scheduledAt) VALUES (?, ?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET scheduleId = excluded.scheduleId, scheduledAt = excluded.scheduledAt
  `),
  scheduleLinkRekey: db.prepare<[string | null, string | null, string]>('UPDATE session_meta SET scheduleId = ?, scheduledAt = ? WHERE sessionId = ?'),
  scheduleLinkClear: db.prepare<[string]>('UPDATE session_meta SET scheduleId = NULL, scheduledAt = NULL WHERE scheduleId = ?'),
  // Session ↔ project assignment lives on session_meta so it survives cache
  // rebuilds. name/starred/archived are left untouched by these statements.
  assignmentSet: db.prepare<[string, string | null, string | null]>(`
    INSERT INTO session_meta (sessionId, projectId, trackId) VALUES (?, ?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET projectId = excluded.projectId, trackId = excluded.trackId
  `),
  // Who launched a session and its squad. Only these columns are written, so
  // the name, the star and the filing stay.
  launchSet: db.prepare<[string, string | null, string | null, string | null]>(`
    INSERT INTO session_meta (sessionId, launchedBy, squadId, squadName) VALUES (?, ?, ?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET launchedBy = excluded.launchedBy, squadId = excluded.squadId, squadName = excluded.squadName
  `),
  tokenHashSet: db.prepare<[string, string | null]>(`
    INSERT INTO session_meta (sessionId, controlTokenHash) VALUES (?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET controlTokenHash = excluded.controlTokenHash
  `),
  tokenHashOwner: db.prepare<[string], { sessionId: string }>('SELECT sessionId FROM session_meta WHERE controlTokenHash = ?'),
  opencodeTextSet: db.prepare<[string]>(`
    INSERT INTO session_meta (sessionId, opencodeText) VALUES (?, 1)
    ON CONFLICT(sessionId) DO UPDATE SET opencodeText = 1
  `),
  opencodeTextClear: db.prepare<[string]>('UPDATE session_meta SET opencodeText = NULL WHERE sessionId = ?'),
  tokenHashClear: db.prepare<[string]>('UPDATE session_meta SET controlTokenHash = NULL WHERE controlTokenHash = ?'),
  tokenHashClearAll: db.prepare<[]>('UPDATE session_meta SET controlTokenHash = NULL WHERE controlTokenHash IS NOT NULL'),
  launchMove: db.prepare<[string, string | null, string | null, string | null, string | null]>(`
    INSERT INTO session_meta (sessionId, launchedBy, squadId, squadName, controlTokenHash) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET launchedBy = excluded.launchedBy, squadId = excluded.squadId,
      squadName = excluded.squadName, controlTokenHash = excluded.controlTokenHash
  `),
  launchClear: db.prepare<[string]>('UPDATE session_meta SET launchedBy = NULL, squadId = NULL, squadName = NULL, controlTokenHash = NULL WHERE sessionId = ?'),
  launchChildrenRekey: db.prepare<[string, string]>('UPDATE session_meta SET launchedBy = ? WHERE launchedBy = ?'),
  launchCount: db.prepare<[string], { n: number }>('SELECT COUNT(*) AS n FROM session_meta WHERE launchedBy = ?'),
  squadMembers: db.prepare<[string], { sessionId: string; squadName: string | null; launchedBy: string | null }>('SELECT sessionId, squadName, launchedBy FROM session_meta WHERE squadId = ? ORDER BY rowid'),
  assignmentClearProject: db.prepare<[string]>('UPDATE session_meta SET projectId = NULL, trackId = NULL WHERE projectId = ?'),
  assignmentClearTrack: db.prepare<[string]>('UPDATE session_meta SET trackId = NULL WHERE trackId = ?'),
  // Plan links
  planLinkInsert: db.prepare<[string, string, string, string, string, string, string | null]>('INSERT INTO plan_links (projectId, file, itemText, sessionId, kind, at, entryId) VALUES (?, ?, ?, ?, ?, ?, ?)'),
  planLinksByProject: db.prepare<[string], PlanLinkRow>('SELECT * FROM plan_links WHERE projectId = ? ORDER BY at'),
  planLinksDeleteByProject: db.prepare<[string]>('DELETE FROM plan_links WHERE projectId = ?'),
  planLinksRekey: db.prepare<[string, string]>('UPDATE plan_links SET sessionId = ? WHERE sessionId = ?'),
  // The plan
  planDocGet: db.prepare<[string], PlanDocRow>('SELECT projectId, body, revision, updatedAt, updatedBy FROM plan_docs WHERE projectId = ?'),
  planDocUpsert: db.prepare<PlanDocRow>(`
    INSERT INTO plan_docs (projectId, body, revision, updatedAt, updatedBy) VALUES (@projectId, @body, @revision, @updatedAt, @updatedBy)
    ON CONFLICT(projectId) DO UPDATE SET body = excluded.body, revision = excluded.revision, updatedAt = excluded.updatedAt, updatedBy = excluded.updatedBy
  `),
  planRevisionInsert: db.prepare<[string, number, string, string, string | null]>('INSERT OR REPLACE INTO plan_doc_revisions (projectId, revision, body, at, by) VALUES (?, ?, ?, ?, ?)'),
  planRevisionsPrune: db.prepare<[string, number]>('DELETE FROM plan_doc_revisions WHERE projectId = ? AND revision <= ?'),
  planRevisionsList: db.prepare<[string, number], PlanDocRevisionRow>('SELECT revision, body, at, by FROM plan_doc_revisions WHERE projectId = ? ORDER BY revision DESC LIMIT ?'),
  planEntriesList: db.prepare<[string], PlanEntryRow>("SELECT * FROM plan_entries WHERE projectId = ? ORDER BY CASE kind WHEN 'phase' THEN 0 WHEN 'item' THEN 1 ELSE 2 END, phaseId, position, createdAt"),
  planEntryInsert: db.prepare<PlanEntryRow>(`
    INSERT INTO plan_entries (id, projectId, kind, phaseId, position, text, done, createdAt, createdBy, updatedAt, updatedBy, deletedAt, archivedAt)
    VALUES (@id, @projectId, @kind, @phaseId, @position, @text, @done, @createdAt, @createdBy, @updatedAt, @updatedBy, @deletedAt, @archivedAt)
  `),
  planImportInsert: db.prepare<PlanImportInput>(`
    INSERT INTO plan_imports (projectId, file, kind, importedAt, sha256, content, backupPath, revision)
    VALUES (@projectId, @file, @kind, @importedAt, @sha256, @content, @backupPath, @revision)
  `),
  planImportsList: db.prepare<[string], PlanImportRow>('SELECT * FROM plan_imports WHERE projectId = ? ORDER BY id'),
  projectPlanStoreSet: db.prepare<[string, string]>('UPDATE projects SET planStore = ? WHERE id = ?'),
  planDocsDeleteByProject: db.prepare<[string]>('DELETE FROM plan_docs WHERE projectId = ?'),
  planRevisionsDeleteByProject: db.prepare<[string]>('DELETE FROM plan_doc_revisions WHERE projectId = ?'),
  planEntriesDeleteByProject: db.prepare<[string]>('DELETE FROM plan_entries WHERE projectId = ?'),
  planImportsDeleteByProject: db.prepare<[string]>('DELETE FROM plan_imports WHERE projectId = ?'),
};

function getMeta(sessionId: string): SessionMetaRow | null {
  return stmts.get.get(sessionId) || null;
}

function getAllMeta(): Map<string, SessionMetaRow> {
  const rows = stmts.getAll.all();
  const map = new Map<string, SessionMetaRow>();
  for (const row of rows) map.set(row.sessionId, row);
  return map;
}

function setName(sessionId: string, name: string | null): void {
  stmts.upsertName.run(sessionId, name);
}

/** Pin or unpin a session. A pin gets a tint the other pinned sessions use least. */
function toggleStar(sessionId: string): { starred: number | null; starTint: number | null } {
  const used = stmts.starTints.all(sessionId).map(r => r.starTint);
  stmts.upsertStar.run({ sessionId, tint: starTints.pickStarTint(used) });
  const row = stmts.get.get(sessionId)!;
  return { starred: row.starred, starTint: row.starTint ?? null };
}

/** The pinned sessions in the order given, the first one 0. Sessions not pinned are left alone. */
const setPinnedOrder = db.transaction((sessionIds: string[]) => {
  let changed = 0;
  sessionIds.forEach((sessionId, rank) => { changed += stmts.setPinRank.run(rank, sessionId).changes; });
  return changed;
});

function setArchived(sessionId: string, archived: unknown): void {
  stmts.upsertArchived.run(sessionId, archived ? 1 : 0);
}

// --- Session cache functions ---

function isCachePopulated(): boolean {
  return stmts.cacheCount.get()!.cnt > 0;
}

function getAllCached(): SessionCacheListRow[] {
  return stmts.cacheGetAll.all();
}

const upsertCachedSessionsBatch = db.transaction((sessions: CachedSessionInput[]) => {
  for (const s of sessions) {
    stmts.cacheUpsert.run(
      s.sessionId, s.folder, s.projectPath, s.summary,
      s.firstPrompt, s.created, s.modified, s.messageCount || 0,
      s.slug || null, s.aiTitle || null, s.fileMtime || null,
      s.runtime || 'claude', s.sessionFile || null,
      s.customTitle || null, s.textContent || null, s.headHash || null,
      s.indexedBytes || 0, s.firstTimestamp || null, s.lastTimestamp || null,
      s.headTexts || null, s.tailTexts || null
    );
  }
});

function upsertCachedSessions(sessions: CachedSessionInput[]): void {
  upsertCachedSessionsBatch(sessions);
}

function getCachedByFolder(folder: string): SessionCacheFolderRow[] {
  return stmts.cacheGetByFolder.all(folder);
}

/** { slug, sessionId, projectPath, created, modified, projectId, archived } for every session with a slug. */
function getSlugSessions(): Array<Omit<SlugSessionRow, 'archived'> & { archived: boolean }> {
  return stmts.cacheGetSlugSessions.all().map(r => ({ ...r, archived: !!r.archived }));
}

function getCachedSession(sessionId: string): SessionCacheRow | null {
  return stmts.cacheGetSession.get(sessionId) || null;
}

function updateCachedAiTitle(sessionId: string, aiTitle: string | null, runtime: string): number {
  return stmts.cacheUpdateAiTitle.run(aiTitle, sessionId, runtime).changes;
}

function deleteCachedSession(sessionId: string): void {
  stmts.cacheDeleteSession.run(sessionId);
}

function deleteCachedFolder(folder: string): void {
  stmts.cacheDeleteFolder.run(folder);
  stmts.metaDelete.run(folder);
}

function getFolderMeta(folder: string): CacheMetaRow | null {
  return stmts.metaGet.get(folder) || null;
}

function getAllFolderMeta(): Map<string, CacheMetaRow> {
  const rows = stmts.metaGetAll.all();
  const map = new Map<string, CacheMetaRow>();
  for (const row of rows) map.set(row.folder, row);
  return map;
}

function setFolderMeta(folder: string, projectPath: string | null, indexMtimeMs: number | null): void {
  stmts.metaUpsert.run(folder, projectPath, indexMtimeMs);
}

// --- FTS search functions ---

const upsertSearchEntriesBatch = db.transaction((entries: SearchEntryInput[]) => {
  for (const e of entries) {
    const folder = e.folder || null;
    const title = e.title || '';
    const body = e.body || '';
    const existing = stmts.searchMapLookup.get(e.id, e.type);
    // Transcript mtime also changes for tool output and CLI bookkeeping. Keep
    // the FTS row when its searchable content is identical, including across
    // app restarts. Comparing the stored text needs no migration or rebuild.
    if (existing && existing.folder === folder &&
        stmts.searchContentMatches.get(existing.rowid, title, body)) continue;

    // Delete any existing FTS row for this (id, type) pair before inserting.
    // search_map uses INSERT OR REPLACE which deletes the old row and creates
    // a new one with a new rowid, but the orphaned FTS5 row keyed to the old
    // rowid would never be cleaned up — causing duplicate search results and
    // unbounded FTS table growth.
    if (existing) {
      stmts.searchDeleteByRowid.run(existing.rowid);
      stmts.searchMapDeleteByRowid.run(existing.rowid);
    }
    const result = stmts.searchInsertMap.run(e.id, e.type, folder);
    stmts.searchInsertFts.run(result.lastInsertRowid, title, body);
  }
});

function deleteSearchSession(sessionId: string): void {
  stmts.searchDeleteBySession.run(sessionId);
  stmts.searchMapDeleteBySession.run(sessionId);
}

function deleteSearchFolder(folder: string): void {
  stmts.searchDeleteByFolder.run(folder);
  stmts.searchMapDeleteByFolder.run(folder);
}

function deleteSearchType(type: string): void {
  stmts.searchDeleteByType.run(type);
  stmts.searchMapDeleteByType.run(type);
}

function upsertSearchEntries(entries: SearchEntryInput[]): void {
  upsertSearchEntriesBatch(entries);
}

function updateSearchTitle(id: string, type: string, title: string): void {
  try {
    stmts.searchUpdateTitle.run(title, id, type);
  } catch {}
}

function searchByType(type: string, query: string, limit = 50, titleOnly = false, sessionIds: string[] | null = null): SearchHitRow[] {
  try {
    // Wrap in double quotes for exact substring matching with trigram tokenizer.
    // This prevents FTS5 from splitting on punctuation (e.g. "spec.md" → "spec" + "md")
    const escaped = '"' + query.replace(/"/g, '""') + '"';
    // FTS5 column filter: prefix with "title:" to restrict match to title column
    const match = titleOnly ? 'title:' + escaped : escaped;
    const scope = sessionIds === null ? null : JSON.stringify(sessionIds);
    return stmts.searchQuery.all(type, match, scope, scope, limit);
  } catch {
    return [];
  }
}

function searchSessionIds(query: string, sessionIds: string[]): string[] {
  if (!query.trim() || !sessionIds.length) return [];
  const match = '"' + query.replace(/"/g, '""') + '"';
  return stmts.searchSessionIds.all(JSON.stringify(sessionIds), match).map(row => row.id);
}

/**
 * The sessions whose messages (the FTS body) hold `query` literally, without
 * regard to case. Quoted as one phrase, so FTS syntax and LIKE wildcards are
 * plain text; under 3 characters, which the trigram index cannot look up,
 * nothing matches. Null when the index refuses the query, or cannot be read:
 * the second is logged, as it is no fault of the query.
 */
function matchSessionBodyIds(query: unknown): string[] | null {
  const text = typeof query === 'string' ? query.trim() : '';
  if (text.length < 3) return [];
  try {
    return stmts.searchSessionBodyIds.all('body:"' + text.replace(/"/g, '""') + '"').map(row => row.id);
  } catch (err) {
    if (!isRefusedFtsQuery(err)) console.warn('[search] The message index could not be read:', (err as { message?: unknown } | null | undefined)?.message || err);
    return null;
  }
}

/** What FTS5 says of a query it cannot parse (a NUL in it ends the phrase early). */
function isRefusedFtsQuery(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null | undefined;
  return e?.code === 'SQLITE_ERROR' && /unterminated string|^fts5: /i.test(String(e.message));
}

/** matchSessionBodyIds, where a query the index refuses finds nothing. */
function searchSessionBodyIds(query: unknown): string[] {
  return matchSessionBodyIds(query) || [];
}

/** The cached sessions that have no search document. */
function getUnindexedSessionIds(): string[] {
  return stmts.cacheGetUnindexedIds.all().map(row => row.sessionId);
}

/** { sessionId, headTexts, tailTexts } of every cached session, or of those in `sessionIds`. */
function getMessageWindows(sessionIds: string[] | null = null): MessageWindowRow[] {
  if (sessionIds === null) return stmts.cacheGetMessageWindows.all();
  return sessionIds.length ? stmts.cacheGetMessageWindowsOf.all(JSON.stringify(sessionIds)) : [];
}

function isSearchIndexPopulated(): boolean {
  const row = db.prepare<[string], { cnt: number }>('SELECT COUNT(*) as cnt FROM search_map WHERE type = ?').get('session')!;
  return row.cnt > 0;
}

// --- Settings functions ---

function getSetting(key: string): unknown {
  const row = stmts.settingsGet.get(key);
  if (!row) return null;
  try { return JSON.parse(row.value); } catch { return row.value; }
}

function setSetting(key: string, value: unknown): void {
  stmts.settingsUpsert.run(key, JSON.stringify(value));
}

function deleteSetting(key: string): void {
  stmts.settingsDelete.run(key);
}

// --- Project functions ---

const PROJECT_PATCH_KEYS = ['name', 'status', 'sharedBranch', 'branchName', 'defaultCwd', 'claudeConfigDir', 'snoozedUntil', 'snoozedAt', 'starred', 'starRank', 'icon', 'modified'];
const TRACK_PATCH_KEYS = ['name', 'cwd', 'cli', 'status', 'sortOrder'];
const SCHEDULE_PATCH_KEYS = ['name', 'trackId', 'cwd', 'prompt', 'every', 'atHour', 'atMinute', 'weekday', 'cron', 'cli', 'enabled', 'catchUp', 'lastRunAt', 'lastSessionId', 'sessionConfig'];

function listProjects(): ProjectRow[] {
  return stmts.projectList.all();
}

function getProject(id: string): ProjectRow | null {
  return stmts.projectGet.get(id) || null;
}

function getProjectBySlug(slug: string): ProjectRow | null {
  return stmts.projectGetBySlug.get(slug) || null;
}

function insertProject(row: ProjectInput): void {
  stmts.projectInsert.run(
    row.id, row.name, row.slug, row.root,
    row.status || 'active', row.sharedBranch === false ? 0 : 1, row.branchName || null,
    row.created, row.modified
  );
}

// Only whitelisted columns can change; the patch is applied with one UPDATE so
// callers cannot rename `id`, `slug` or `root` by accident.
function updatePatch(table: string, allowed: readonly string[], id: string, patch: Record<string, unknown>): number {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const key of allowed) {
    if (!(key in patch)) continue;
    sets.push(`${key} = ?`);
    let value = patch[key];
    if (key === 'sharedBranch' || key === 'starred') value = value ? 1 : 0;
    values.push(value === undefined ? null : value);
  }
  if (!sets.length) return 0;
  values.push(id);
  return db.prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`).run(...values).changes;
}

function updateProject(id: string, patch: Record<string, unknown>): number {
  return updatePatch('projects', PROJECT_PATCH_KEYS, id, patch);
}

const deleteProjectTx = db.transaction((id: string) => {
  stmts.assignmentClearProject.run(id);
  stmts.tracksDeleteByProject.run(id);
  stmts.schedulesDeleteByProject.run(id);
  stmts.projectFoldersDeleteByProject.run(id);
  stmts.planLinksDeleteByProject.run(id);
  // projects.ts exports the plan into the folder first (plan-migration.ts exportPlanFiles).
  stmts.planDocsDeleteByProject.run(id);
  stmts.planRevisionsDeleteByProject.run(id);
  stmts.planEntriesDeleteByProject.run(id);
  stmts.planImportsDeleteByProject.run(id);
  stmts.projectDelete.run(id);
});

// --- Plan links ---

function insertPlanLink(row: PlanLinkInput): void {
  stmts.planLinkInsert.run(row.projectId, row.file, row.itemText, row.sessionId, row.kind, row.at || new Date().toISOString(), row.entryId || null);
}

function listPlanLinks(projectId: string): PlanLinkRow[] {
  return stmts.planLinksByProject.all(projectId);
}

/** A session that started under a temporary id keeps its links once the real id is known. */
function rekeyPlanLinks(fromId: string, toId: string): number {
  return stmts.planLinksRekey.run(toId, fromId).changes;
}

function deleteProject(id: string): void {
  deleteProjectTx(id);
}

// --- The plan (plan-store.ts) ---

function getPlanDoc(projectId: string): PlanDocRow | null {
  return stmts.planDocGet.get(projectId) || null;
}

/** The text, and the same text as one of the last versions; older ones go. */
const savePlanDocTx = db.transaction((row: PlanDocRow) => {
  stmts.planDocUpsert.run(row);
  stmts.planRevisionInsert.run(row.projectId, row.revision, row.body, row.updatedAt || new Date().toISOString(), row.updatedBy);
  stmts.planRevisionsPrune.run(row.projectId, row.revision - PLAN_REVISIONS_KEPT);
});

function savePlanDoc(row: PlanDocRow): void {
  savePlanDocTx(row);
}

function listPlanDocRevisions(projectId: string, limit: number): PlanDocRevisionRow[] {
  return stmts.planRevisionsList.all(projectId, limit);
}

function listPlanEntries(projectId: string): PlanEntryRow[] {
  return stmts.planEntriesList.all(projectId);
}

function insertPlanEntry(row: PlanEntryRow): void {
  stmts.planEntryInsert.run(row);
}

const PLAN_ENTRY_PATCH_KEYS = ['text', 'done', 'position', 'phaseId', 'deletedAt', 'archivedAt', 'updatedAt', 'updatedBy'];

function updatePlanEntry(id: string, patch: PlanEntryPatch): number {
  const keys = PLAN_ENTRY_PATCH_KEYS.filter(key => key in patch);
  if (!keys.length) return 0;
  const values = keys.map(key => {
    const value = (patch as Record<string, unknown>)[key];
    return (value === undefined ? null : value) as SqlValue;
  });
  return db.prepare(`UPDATE plan_entries SET ${keys.map(key => `${key} = ?`).join(', ')} WHERE id = ?`).run(...values, id).changes;
}

function insertPlanImport(row: PlanImportInput): number {
  return Number(stmts.planImportInsert.run(row).lastInsertRowid);
}

function listPlanImports(projectId: string): PlanImportRow[] {
  return stmts.planImportsList.all(projectId);
}

function updatePlanImport(id: number, patch: { kind?: string; backupPath?: string | null; revision?: number | null }): number {
  const keys = ['kind', 'backupPath', 'revision'].filter(key => key in patch);
  if (!keys.length) return 0;
  const values = keys.map(key => ((patch as Record<string, unknown>)[key] ?? null) as SqlValue);
  return db.prepare(`UPDATE plan_imports SET ${keys.map(key => `${key} = ?`).join(', ')} WHERE id = ?`).run(...values, id).changes;
}

function setProjectPlanStore(projectId: string, store: string): void {
  stmts.projectPlanStoreSet.run(store, projectId);
}

/** fn as one transaction, taken before reading (a nested call is a savepoint of the outer one). */
function planTransaction<T>(fn: () => T): T {
  return db.inTransaction ? db.transaction(fn)() : db.transaction(fn).immediate();
}

function listProjectFolders(projectId: string): ProjectFolderRow[] {
  return stmts.projectFoldersList.all(projectId);
}

/** A project's language-server choices (lsp/project-servers.js), or null when none were saved. */
function getProjectLspServers(id: string): unknown {
  const row = db.prepare<[string], { lspServers: string | null }>('SELECT lspServers FROM projects WHERE id = ?').get(id);
  if (!row || !row.lspServers) return null;
  try { return JSON.parse(row.lspServers); } catch { return null; }
}

function setProjectLspServers(id: string, value: unknown): number {
  return db.prepare<[string | null, string]>('UPDATE projects SET lspServers = ? WHERE id = ?').run(value ? JSON.stringify(value) : null, id).changes;
}

function listAllProjectFolders(): ProjectFolderRow[] {
  return stmts.projectFoldersListAll.all();
}

function upsertProjectFolder(row: ProjectFolderInput): void {
  stmts.projectFolderUpsert.run(
    row.projectId, row.path, row.mode || 'in-place',
    row.sourcePath || null, row.branch || null, row.sortOrder || 0
  );
}

function deleteProjectFolder(projectId: string, folderPath: string): void {
  stmts.projectFolderDelete.run(projectId, folderPath);
}

function listTracks(projectId: string): TrackRow[] {
  return stmts.tracksList.all(projectId);
}

function listAllTracks(): TrackRow[] {
  return stmts.tracksListAll.all();
}

function getTrack(id: string): TrackRow | null {
  return stmts.trackGet.get(id) || null;
}

function insertTrack(row: TrackInput): void {
  stmts.trackInsert.run(
    row.id, row.projectId, row.name, row.cwd || null, row.cli || null,
    row.status || 'active', row.sortOrder || 0, row.created
  );
}

function updateTrack(id: string, patch: Record<string, unknown>): number {
  return updatePatch('tracks', TRACK_PATCH_KEYS, id, patch);
}

const deleteTrackTx = db.transaction((id: string, archiveSessions: boolean): string[] => {
  const track = stmts.trackGet.get(id);
  if (!track) return [];
  const sessionIds = db.prepare<[string], { sessionId: string }>('SELECT sessionId FROM session_meta WHERE trackId = ?').all(id).map(row => row.sessionId);
  db.prepare<[string, number, string]>(`UPDATE session_meta SET formerTrackName = ?, trackId = NULL,
    archived = CASE WHEN ? THEN 1 ELSE archived END WHERE trackId = ?`).run(track.name, archiveSessions ? 1 : 0, id);
  stmts.trackDelete.run(id);
  // Its schedules stay in the project, under General, like its sessions.
  stmts.schedulesClearTrack.run(id);
  return sessionIds;
});

function deleteTrack(id: string, { archiveSessions = false }: { archiveSessions?: boolean } = {}): string[] {
  return deleteTrackTx(id, archiveSessions);
}

// --- Schedules ---

function scheduleFromRow(row: ScheduleRow | undefined): Schedule | null {
  return row ? { ...row, sessionConfig: row.sessionConfig ? JSON.parse(row.sessionConfig) as Record<string, unknown> : {} } : null;
}

function listSchedules(): Array<Schedule | null> {
  return stmts.schedulesListAll.all().map(scheduleFromRow);
}

function listSchedulesByProject(projectId: string): Array<Schedule | null> {
  return stmts.schedulesListByProject.all(projectId).map(scheduleFromRow);
}

function getSchedule(id: string): Schedule | null {
  return scheduleFromRow(stmts.scheduleGet.get(id));
}

function insertSchedule(row: ScheduleInput): void {
  stmts.scheduleInsert.run(
    row.id, row.name, row.projectId || null, row.trackId || null, row.cwd || null,
    row.prompt, row.every,
    row.atHour ?? null, row.atMinute ?? null, row.weekday ?? null, row.cron || null,
    row.cli || null, row.enabled === false ? 0 : 1, row.catchUp ? 1 : 0,
    row.sourceFile || null, row.lastRunAt || null, row.lastSessionId || null, row.created,
    JSON.stringify(row.sessionConfig || {})
  );
}

function getImportedScheduleFiles(): string[] {
  return stmts.scheduleImportList.all().map(row => row.sourceFile);
}

// Both writes commit together. A failed schedule insert leaves the file
// eligible for retry; a repeated scan cannot create a second schedule.
const importLegacySchedule = db.transaction((row: ScheduleInput): boolean => {
  if (!row.sourceFile) throw new Error('An imported schedule needs a source file');
  const recorded = stmts.scheduleImportRecord.run(row.sourceFile, row.created);
  if (!recorded.changes) return false;
  insertSchedule(row);
  return true;
});

function updateSchedule(id: string, patch: Record<string, unknown>): number {
  const clean = { ...patch };
  if ('sessionConfig' in clean) clean.sessionConfig = JSON.stringify(clean.sessionConfig || {});
  if ('enabled' in clean) clean.enabled = clean.enabled ? 1 : 0;
  if ('catchUp' in clean) clean.catchUp = clean.catchUp ? 1 : 0;
  return updatePatch('schedules', SCHEDULE_PATCH_KEYS, id, clean);
}

const deleteScheduleTx = db.transaction((id: string) => {
  const row = stmts.scheduleGet.get(id);
  if (row?.sourceFile) stmts.scheduleImportRecord.run(row.sourceFile, row.created);
  stmts.scheduleLinkClear.run(id);
  stmts.scheduleDelete.run(id);
});

function deleteSchedule(id: string): void {
  deleteScheduleTx(id);
}

/** A session started by a schedule: the row remembers it, and the schedule remembers the run. */
const recordScheduleRunTx = db.transaction((scheduleId: string, sessionId: string, at: string) => {
  stmts.scheduleLinkSet.run(sessionId, scheduleId, at);
  db.prepare<[string, string, string]>('UPDATE schedules SET lastRunAt = ?, lastSessionId = ? WHERE id = ?').run(at, sessionId, scheduleId);
});

function recordScheduleRun(scheduleId: string, sessionId: string, at: string): void {
  recordScheduleRunTx(scheduleId, sessionId, at);
}

// A session that started under a temporary id keeps its schedule link once
// the real id is known (codex).
const rekeyScheduleSessionTx = db.transaction((fromId: string, toId: string) => {
  const row = stmts.get.get(fromId);
  if (row?.scheduleId) {
    stmts.scheduleLinkSet.run(toId, row.scheduleId, row.scheduledAt);
    stmts.scheduleLinkRekey.run(null, null, fromId);
  }
  stmts.scheduleRekeySession.run(toId, fromId);
});

function rekeyScheduleSession(fromId: string, toId: string): void {
  rekeyScheduleSessionTx(fromId, toId);
}

function setSessionLaunch(sessionId: string, { launchedBy, squadId, squadName }: SessionLaunchInput = {}): void {
  stmts.launchSet.run(sessionId, launchedBy || null, squadId || null, squadName || null);
}

function setControlTokenHash(sessionId: string, hash: string | null | undefined): void {
  stmts.tokenHashSet.run(sessionId, hash || null);
}

/** The session a token hash belongs to, or null. An empty hash belongs to nobody. */
function sessionIdForTokenHash(hash: string | null | undefined): string | null {
  if (!hash) return null;
  return stmts.tokenHashOwner.get(hash)?.sessionId || null;
}

/** One token stops working, whatever its session's id is by now. */
function clearControlTokenHash(hash: string | null | undefined): void {
  if (hash) stmts.tokenHashClear.run(hash);
}

/** Every token stops working, until its session gets a new one. */
function clearControlTokenHashes(): void {
  stmts.tokenHashClearAll.run();
}

/** Whether an OpenCode session has Axiboard's instructions (opencode-tools.js). Only this column is written. */
function setOpencodeText(sessionId: string, written: unknown): void {
  if (written) stmts.opencodeTextSet.run(sessionId);
  else stmts.opencodeTextClear.run(sessionId);
}

// A session whose id changes (codex learns its real id late; claude forks or
// accepts a plan) keeps who launched it, its squad and its token, and the
// sessions it launched keep pointing at it. The values move, never copy, so a
// token hash is on one row only.
const rekeySessionLaunchTx = db.transaction((fromId: string, toId: string) => {
  const row = stmts.get.get(fromId);
  if (row && (row.launchedBy || row.squadId || row.squadName || row.controlTokenHash)) {
    stmts.launchMove.run(toId, row.launchedBy, row.squadId, row.squadName, row.controlTokenHash);
    stmts.launchClear.run(fromId);
  }
  stmts.launchChildrenRekey.run(toId, fromId);
});

function rekeySessionLaunch(fromId: string, toId: string): void {
  if (fromId === toId) return;
  rekeySessionLaunchTx(fromId, toId);
}

function countLaunchedBy(sessionId: string): number {
  return stmts.launchCount.get(sessionId)!.n;
}

function squadMembers(squadId: string): Array<{ sessionId: string; squadName: string | null; launchedBy: string | null }> {
  return stmts.squadMembers.all(squadId);
}

function setSessionAssignment(sessionId: string, projectId?: string | null, trackId?: string | null): void {
  stmts.assignmentSet.run(sessionId, projectId || null, trackId || null);
}

// A fork inherits its parent's project and track.
function copySessionAssignment(fromId: string, toId: string): boolean {
  const row = stmts.get.get(fromId);
  if (!row || (!row.projectId && !row.trackId)) return false;
  stmts.assignmentSet.run(toId, row.projectId || null, row.trackId || null);
  return true;
}

// A Codex session runs under a temporary id until its transcript appears; the
// assignment recorded at launch has to follow it to the real id.
function moveSessionAssignment(fromId: string, toId: string): boolean {
  const copied = copySessionAssignment(fromId, toId);
  if (copied) stmts.assignmentSet.run(fromId, null, null);
  return copied;
}

function closeDb(): void {
  try { db.close(); } catch {}
}

// Read/modify/write settings used by the index worker must not overwrite a
// preference saved by the UI between the read and write.
function withImmediateTransaction<T>(fn: () => T): T {
  return db.transaction(fn).immediate();
}

const api = {
  getMeta, getAllMeta, setName, toggleStar, setPinnedOrder, setArchived,
  isCachePopulated, getAllCached, getCachedByFolder, getCachedSession, upsertCachedSessions,
  updateCachedAiTitle, getSlugSessions,
  deleteCachedSession, deleteCachedFolder,
  getFolderMeta, getAllFolderMeta, setFolderMeta,
  upsertSearchEntries, updateSearchTitle, deleteSearchSession, deleteSearchFolder, deleteSearchType,
  searchByType, searchSessionIds, searchSessionBodyIds, matchSessionBodyIds, getMessageWindows, getUnindexedSessionIds,
  isSearchIndexPopulated, searchFtsRecreated,
  getSetting, setSetting, deleteSetting,
  listProjects, getProject, getProjectBySlug, insertProject, updateProject, deleteProject,
  listProjectFolders, listAllProjectFolders, upsertProjectFolder, deleteProjectFolder,
  getProjectLspServers, setProjectLspServers,
  listTracks, listAllTracks, getTrack, insertTrack, updateTrack, deleteTrack,
  listSchedules, listSchedulesByProject, getSchedule, insertSchedule, updateSchedule, deleteSchedule,
  getImportedScheduleFiles, importLegacySchedule,
  recordScheduleRun, rekeyScheduleSession,
  setSessionAssignment, copySessionAssignment, moveSessionAssignment,
  setSessionLaunch, setControlTokenHash, sessionIdForTokenHash, clearControlTokenHash, clearControlTokenHashes, rekeySessionLaunch, countLaunchedBy, squadMembers,
  setOpencodeText,
  insertPlanLink, listPlanLinks, rekeyPlanLinks,
  getPlanDoc, savePlanDoc, listPlanDocRevisions, listPlanEntries, insertPlanEntry, updatePlanEntry,
  insertPlanImport, listPlanImports, updatePlanImport, setProjectPlanStore, planTransaction,
  closeDb,
  DATA_DIR,
  withImmediateTransaction,
};
module.exports = api;
