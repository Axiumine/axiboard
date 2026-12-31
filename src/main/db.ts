// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createAgentTables } from './agents/schema';
import { openDatabase } from './db-open';
import { createSessionTables, prepareSessionDefaults, reconcileSessionCache, rereadOnce, runMigrations } from './db-schema';
import { createPlanEntryTables, createPlanImportTables, createPlanLinkTables, createPlanTextTables, createProjectTables, createScheduleTables, createSearchTables, reconcileProjects, reconcileSessionMeta, recordLegacyImports, tintPinnedSessions } from './db-schema-projects';
import { prepareStatements } from './db-statements';
import { cacheReads, cacheWrites, folderMetaStore, metaStore } from './db-sessions';
import { searchReads, searchWrites, settingsStore } from './db-search';
import { folderStore, projectStore, trackStore } from './db-projects';
import { scheduleEdits, scheduleRuns, scheduleStore } from './db-schedules';
import { assignmentStore, launchStore, tokenStore } from './db-launches';
import { planDocStore, planEntryStore, planLinkStore } from './db-plans';

declare const module: { exports: unknown }; // This file stays CommonJS: the tests replace functions of what it exports.

// AXIBOARD_DATA_DIR overrides the data dir so a dev/test instance can run
// alongside the installed app without sharing its DB (main.js also isolates
// Electron userData / the single-instance lock off the same variable).
const DATA_DIR = process.env.AXIBOARD_DATA_DIR ? path.resolve(process.env.AXIBOARD_DATA_DIR) : path.join(os.homedir(), '.axiboard');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'axiboard.db');

// Asked before the database is opened, which creates the file.
const freshInstall = !fs.existsSync(DB_PATH);
const db = openDatabase(DB_PATH);

/** Every table, made or brought up to date, in the order they were added. Returns whether the search index was dropped. */
function prepareSchema(database: Database.Database): boolean {
  createSessionTables(database);
  prepareSessionDefaults(database, freshInstall);
  // --- Migrations ---
  const searchDropped = runMigrations(database, DB_PATH);
  reconcileSessionCache(database);
  rereadOnce(database);
  createProjectTables(database);
  createScheduleTables(database);
  recordLegacyImports(database);
  reconcileSessionMeta(database);
  tintPinnedSessions(database);
  reconcileProjects(database);
  createPlanLinkTables(database);
  createPlanTextTables(database);
  createPlanEntryTables(database);
  createPlanImportTables(database);
  createSearchTables(database);
  createAgentTables(database); // The list of the projects reads whose session is an agent's.
  return searchDropped;
}

const searchFtsRecreated = prepareSchema(db);
const stmts = prepareStatements(db);
const runs = scheduleRuns(db, stmts);

function closeDb(): void {
  try {
    db.close();
  } catch {
    /* it is closed already */
  }
}

// Read/modify/write settings used by the index worker must not overwrite a
// preference saved by the UI between the read and write.
function withImmediateTransaction<T>(fn: () => T): T {
  return db.transaction(fn).immediate();
}

const api = {
  ...metaStore(db, stmts),
  ...cacheReads(stmts),
  ...cacheWrites(db, stmts),
  ...folderMetaStore(stmts),
  ...searchWrites(db, stmts),
  ...searchReads(db, stmts),
  searchFtsRecreated,
  ...settingsStore(stmts),
  ...projectStore(db, stmts),
  ...folderStore(db, stmts),
  ...trackStore(db, stmts),
  ...scheduleStore(db, stmts),
  ...scheduleEdits(db, stmts),
  ...runs,
  ...assignmentStore(stmts),
  ...launchStore(db, stmts, runs.rekeyScheduleSession),
  ...tokenStore(stmts),
  ...planLinkStore(db, stmts),
  ...planDocStore(db, stmts),
  ...planEntryStore(db, stmts),
  closeDb,
  database: db, // the open database, for a store of its own (notification-center.ts)
  DATA_DIR,
  withImmediateTransaction,
};
module.exports = api;
