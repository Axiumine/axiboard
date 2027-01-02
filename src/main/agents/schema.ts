// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of the agent profiles. Made when missing, by the store that uses them.
//
// A link of a session (agent_profile_sessions) outlives its agent, with the agent's name and without its choices.
// "by" and "on" are words of SQL: those columns are written between quotes.

import type Database from 'better-sqlite3';
import { createTrialTables, TRIALS_OF_PROJECT } from './trials/schema';
import { QUALITY_OF_PROJECT, createQualityTables } from './quality/schema';
import { createUnattendedTables } from './unattended-tables';
import { createLinkTable } from './repository/links';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS agent_profiles (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    instructions TEXT NOT NULL,
    revision INTEGER NOT NULL,
    cli TEXT NOT NULL,
    model TEXT NOT NULL,
    effort TEXT NOT NULL,
    claudeConfigDir TEXT NOT NULL,
    permissions TEXT NOT NULL,
    toolGroups TEXT,
    callable INTEGER NOT NULL,
    proposes INTEGER NOT NULL,
    icon TEXT NOT NULL,
    color TEXT NOT NULL,
    status TEXT NOT NULL,
    sortOrder INTEGER NOT NULL,
    origin TEXT NOT NULL,
    approved INTEGER NOT NULL,
    catalogId TEXT,
    firstUsedAt TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS agent_profile_revisions (
    profileId TEXT NOT NULL,
    revision INTEGER NOT NULL,
    instructions TEXT NOT NULL,
    at TEXT NOT NULL,
    "by" TEXT NOT NULL,
    PRIMARY KEY (profileId, revision)
  );
  CREATE TABLE IF NOT EXISTS agent_profile_sessions (
    sessionId TEXT PRIMARY KEY,
    profileId TEXT NOT NULL,
    profileName TEXT NOT NULL,
    revision INTEGER NOT NULL,
    how TEXT NOT NULL,
    fromSessionId TEXT,
    projectId TEXT,
    choices TEXT,
    toolLimit TEXT,
    startedAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_agent_profile_sessions ON agent_profile_sessions(profileId, startedAt);
  CREATE TABLE IF NOT EXISTS agent_profile_memory (
    id TEXT PRIMARY KEY,
    profileId TEXT NOT NULL,
    projectId TEXT,
    kind TEXT NOT NULL,
    text TEXT NOT NULL,
    state TEXT NOT NULL,
    replaces TEXT,
    removes INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    "by" TEXT NOT NULL,
    sourceSessionId TEXT,
    evidence TEXT NOT NULL DEFAULT '[]',
    stale INTEGER NOT NULL DEFAULT 0,
    repository TEXT,
    staleReason TEXT NOT NULL DEFAULT '',
    ignored TEXT NOT NULL DEFAULT '[]',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_agent_profile_memory ON agent_profile_memory(profileId);
  CREATE TABLE IF NOT EXISTS agent_profile_skills (
    id TEXT PRIMARY KEY,
    profileId TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    body TEXT NOT NULL,
    files TEXT NOT NULL DEFAULT '[]',
    "on" INTEGER NOT NULL DEFAULT 1,
    approvedHash TEXT NOT NULL DEFAULT '',
    proposal TEXT,
    used INTEGER NOT NULL DEFAULT 0,
    lastUsedAt TEXT,
    source TEXT NOT NULL DEFAULT '',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    UNIQUE (profileId, name)
  );
  CREATE TABLE IF NOT EXISTS agent_profile_actions (
    id TEXT PRIMARY KEY,
    profileId TEXT NOT NULL,
    name TEXT NOT NULL,
    prompt TEXT NOT NULL,
    opens TEXT NOT NULL,
    shortcut TEXT NOT NULL DEFAULT '',
    sortOrder INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_agent_profile_actions ON agent_profile_actions(profileId);
  CREATE TABLE IF NOT EXISTS agent_asks (
    id TEXT PRIMARY KEY,
    sessionId TEXT NOT NULL,
    projectId TEXT,
    profileId TEXT NOT NULL,
    profileName TEXT NOT NULL,
    cli TEXT NOT NULL,
    question TEXT NOT NULL,
    outcome TEXT NOT NULL,
    askedAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_agent_asks ON agent_asks(askedAt);
  CREATE TABLE IF NOT EXISTS agent_profile_defaults (
    scope TEXT NOT NULL,
    scopeId TEXT NOT NULL,
    projectId TEXT NOT NULL,
    profileId TEXT NOT NULL,
    PRIMARY KEY (scope, scopeId)
  );
`;

/** What a project has in these tables, by its projectId. */
const OF_PROJECT = ['agent_profile_memory', 'agent_profile_sessions', 'agent_profile_defaults', 'agent_asks', 'agent_waits', 'agent_night_items', ...TRIALS_OF_PROJECT];

/** The agents that were used before the first use was kept: their first session that is still known. */
const FIRST_USES = 'UPDATE agent_profiles SET firstUsedAt = (SELECT MIN(startedAt) FROM agent_profile_sessions WHERE profileId = agent_profiles.id)';

/** The columns a table got after it was first made, and what fills one that is new. */
const ADDED: ReadonlyArray<readonly [string, string, string, string?]> = [
  ['agent_profile_memory', 'repository', 'TEXT'],
  ['agent_profile_memory', 'staleReason', "TEXT NOT NULL DEFAULT ''"],
  ['agent_profile_memory', 'ignored', "TEXT NOT NULL DEFAULT '[]'"],
  ['agent_profile_skills', 'files', "TEXT NOT NULL DEFAULT '[]'"],
  ['agent_profiles', 'catalogId', 'TEXT'],
  ['agent_profiles', 'firstUsedAt', 'TEXT', FIRST_USES],
  ['agent_profiles', 'textsFrom', 'TEXT'],
];

export function createAgentTables(db: Database.Database): void {
  db.exec(SCHEMA);
  createTrialTables(db);
  createQualityTables(db);
  createUnattendedTables(db);
  createLinkTable(db);
  for (const [table, column, type, fill = ''] of ADDED) {
    const columns = db.prepare<[], { name: string }>(`PRAGMA table_info(${table})`).all();
    // Both or neither: a column that is there is never filled again.
    if (!columns.some(({ name }) => name === column)) db.transaction(() => db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}; ${fill}`))();
  }
}

/** A project that is deleted takes its memory, its sessions' links and its default agents. The agents stay. */
export function forgetAgentProject(db: Database.Database, projectId: string): void {
  createAgentTables(db);
  for (const table of [...OF_PROJECT, ...QUALITY_OF_PROJECT]) db.prepare<[string]>(`DELETE FROM ${table} WHERE projectId = ?`).run(projectId);
  // A calibration names its project and repository inside its run, which has no projectId of its own.
  db.prepare<[string]>("DELETE FROM agent_trial_runs WHERE json_extract(data, '$.projectId') = ?").run(projectId);
}
