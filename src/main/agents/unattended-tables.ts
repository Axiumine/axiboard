// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of the unattended work, made with those of the agent profiles (schema.ts). What a deleted project had goes
// through OF_PROJECT there; what a deleted agent had goes with the trigger here.

import type Database from 'better-sqlite3';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS agent_waits (
    id TEXT PRIMARY KEY,
    sessionId TEXT NOT NULL,
    projectId TEXT,
    spec TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    expiresAt INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS agent_night_items (
    id TEXT PRIMARY KEY,
    batchId TEXT NOT NULL,
    projectId TEXT NOT NULL,
    repository TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL,
    text TEXT NOT NULL,
    entryId TEXT NOT NULL,
    profileId TEXT NOT NULL,
    startAt INTEGER NOT NULL,
    until INTEGER NOT NULL,
    parallel INTEGER NOT NULL,
    status TEXT NOT NULL,
    sessionId TEXT,
    branch TEXT,
    detail TEXT NOT NULL DEFAULT '',
    startedAt INTEGER,
    endedAt INTEGER
  );
  CREATE TABLE IF NOT EXISTS agent_profile_limits (
    profileId TEXT PRIMARY KEY,
    weeklyTokens INTEGER NOT NULL
  );
  CREATE TRIGGER IF NOT EXISTS agent_unattended_gone AFTER DELETE ON agent_profiles BEGIN
    DELETE FROM agent_profile_limits WHERE profileId = OLD.id;
    UPDATE agent_night_items SET status = 'cancelled', detail = 'The agent was deleted.' WHERE profileId = OLD.id AND status = 'queued';
  END;
`;

export function createUnattendedTables(db: Database.Database): void {
  db.exec(SCHEMA);
  // A queue made before it had a repository.
  if (!db.prepare("SELECT name FROM pragma_table_info('agent_night_items') WHERE name = 'repository'").all().length) db.exec("ALTER TABLE agent_night_items ADD COLUMN repository TEXT NOT NULL DEFAULT ''");
}
