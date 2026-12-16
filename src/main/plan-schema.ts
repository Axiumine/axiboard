// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of a project's plan (plan-store.ts), made or brought up to date
// as db.ts opens the database.

import type Database from 'better-sqlite3';

function addPlanStore(db: Database.Database): void {
  const cols = new Set(db.prepare<[], { name: string }>('PRAGMA table_info(projects)').all().map(c => c.name));
  // 'files' until its plan is moved; every project that existed before starts so.
  if (!cols.has('planStore')) db.exec("ALTER TABLE projects ADD COLUMN planStore TEXT DEFAULT 'files'");
}

function createDocs(db: Database.Database): void {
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

function createEntries(db: Database.Database): void {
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
}

function addArchive(db: Database.Database): void {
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

function createImports(db: Database.Database): void {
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

// Before 1.5 a project's plan was three files in its folder: plan.md (the
// text), plan-tracker.md (the phases and their items) and todos.md. Sessions
// that edited them at once could lose each other's changes. Now they are rows,
// each change one transaction; plan-migration.ts moves a project's files here
// once, with a backup, and projects.planStore says whether it did.
export function createPlanTables(db: Database.Database): void {
  addPlanStore(db);
  createDocs(db);
  createEntries(db);
  addArchive(db);
  createImports(db);
}
