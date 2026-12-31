// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of the projects (db.ts): the projects themselves, their folders, tracks, schedules and plan, and the search
// index. Made when missing and brought to the columns this version needs.

import type Database from 'better-sqlite3';
import * as starTints from '../../shared/src/star-tints';
import { keepPlanMarks } from './plan-marks';

// --- Projects ---
// A project is a piece of work with a folder on disk (`root`). It attaches
// zero or more folders (the cwds sessions run in) and, later, tracks. Sessions
// are assigned through session_meta.projectId / trackId. These live in their
// own tables, never under the `project:<path>` settings key, because hiding a
// folder deletes that key (see remove-project in main.js).
//
// Same rule as above: tables and columns are ensured by inspecting the schema,
// not by db_version, so a DB touched by a parallel branch still gets them.
export function createProjectTables(db: Database.Database): void {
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
}

// A scheduled task: a saved prompt plus a time. It lives in exactly one place,
// decided by projectId — set, it is listed in the project view under trackId
// (null = General) and runs in the track's cwd; null, it is a folder schedule
// listed on the Sessions tab under `cwd`. Timing is stored as fields
// (`every`, atHour, atMinute, weekday); `every = 'cron'` keeps a raw cron
// string only for schedules imported from the old schedule-*.md files; `every = 'once'` keeps its run's instant (ISO, UTC) in `runAt`.
export function createScheduleTables(db: Database.Database): void {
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
    const cols = new Set(
      db
        .prepare<[], { name: string }>('PRAGMA table_info(schedules)')
        .all()
        .map((c) => c.name),
    );
    // agentProfileId: the agent a task runs as. agentApproval: JSON of the permissions approved for it, and by whom.
    for (const column of ['sessionConfig', 'runAt', 'agentProfileId', 'agentApproval']) if (!cols.has(column)) db.exec(`ALTER TABLE schedules ADD COLUMN ${column} TEXT`);
  }
}

export function recordLegacyImports(db: Database.Database): void {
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
}

/** The columns of session_meta added since its first version, in the order they came. */
const SESSION_META_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ['projectId', 'TEXT'],
  ['trackId', 'TEXT'],
  ['formerTrackName', 'TEXT'],
  // Which schedule started the session, and when it fired. Read by the
  // session row's clock chip; nothing else depends on it.
  ['scheduleId', 'TEXT'],
  ['scheduledAt', 'TEXT'],
  // The color of a pinned session's star (an index into star-tints.js), so
  // several pinned sessions tell apart. Null while not pinned.
  ['starTint', 'INTEGER'],
  // A pinned session's place among its project's pinned ones, from a drag
  // (pinned-order.js). Null until the first drag, and again once unpinned.
  ['pinRank', 'INTEGER'],
  // The session that launched this one, and the squad it was launched into
  // (session-control.js). controlTokenHash is the hash of the secret the
  // session's tools authenticate with; the secret itself is never stored, and
  // the hash never leaves the main process.
  ['launchedBy', 'TEXT'],
  ['squadId', 'TEXT'],
  ['squadName', 'TEXT'],
  ['controlTokenHash', 'TEXT'],
  // 1 while an OpenCode session has Axiboard's instructions in OpenCode
  // (opencode-tools.js): only such a session is asked to drop them when it is
  // resumed with the tools off. Keyed by OpenCode's own id.
  ['opencodeText', 'INTEGER'],
];

export function reconcileSessionMeta(db: Database.Database): void {
  const cols = new Set(
    db
      .prepare<[], { name: string }>('PRAGMA table_info(session_meta)')
      .all()
      .map((c) => c.name),
  );
  for (const [column, type] of SESSION_META_COLUMNS) if (!cols.has(column)) db.exec(`ALTER TABLE session_meta ADD COLUMN ${column} ${type}`);
}

export function tintPinnedSessions(db: Database.Database): void {
  // Sessions pinned before tints existed, or by an older Axiboard sharing
  // this database, get theirs here, each one different while the palette lasts.
  const untinted = db.prepare<[], { sessionId: string }>('SELECT sessionId FROM session_meta WHERE starred = 1 AND starTint IS NULL ORDER BY sessionId').all();
  if (untinted.length) {
    const used = db
      .prepare<[], { starTint: number }>('SELECT starTint FROM session_meta WHERE starred = 1 AND starTint IS NOT NULL')
      .all()
      .map((r) => r.starTint);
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

export function reconcileProjects(db: Database.Database): void {
  // Where a project's sessions start by default (null = the project folder).
  // Tracks inherit it unless they set their own cwd.
  const cols = new Set(
    db
      .prepare<[], { name: string }>('PRAGMA table_info(projects)')
      .all()
      .map((c) => c.name),
  );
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
export function createPlanLinkTables(db: Database.Database): void {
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
    const cols = new Set(
      db
        .prepare<[], { name: string }>('PRAGMA table_info(plan_links)')
        .all()
        .map((c) => c.name),
    );
    // The entry a link is about, once the plan is in the database (plan-store.ts).
    if (!cols.has('entryId')) db.exec('ALTER TABLE plan_links ADD COLUMN entryId TEXT');
  }
}

// --- The plan of a project (plan-store.ts) ---
// Before 1.5 a project's plan was three files in its folder: plan.md (the
// text), plan-tracker.md (the phases and their items) and todos.md. Sessions
// that edited them at once could lose each other's changes. Now they are rows,
// each change one transaction; plan-migration.ts moves a project's files here
// once, with a backup, and projects.planStore says whether it did.
export function createPlanTextTables(db: Database.Database): void {
  {
    const cols = new Set(
      db
        .prepare<[], { name: string }>('PRAGMA table_info(projects)')
        .all()
        .map((c) => c.name),
    );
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
}

export function createPlanEntryTables(db: Database.Database): void {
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
    const cols = new Set(
      db
        .prepare<[], { name: string }>('PRAGMA table_info(plan_entries)')
        .all()
        .map((c) => c.name),
    );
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
  keepPlanMarks(db); // when each entry was closed, and by whom
}

export function createPlanImportTables(db: Database.Database): void {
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
}

/** FTS5 full-text search. */
export function createSearchTables(db: Database.Database): void {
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
}
