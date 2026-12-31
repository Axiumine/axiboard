// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of the reviews, the landing rules, the roles of a project, the two-agent tries, the goals of delegated
// sessions and the resume notes. Made with the other tables of the agents (agents/schema.ts).

import type Database from 'better-sqlite3';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS agent_reviews (
    id TEXT PRIMARY KEY,
    projectId TEXT NOT NULL,
    folder TEXT NOT NULL,
    branch TEXT NOT NULL,
    commitHash TEXT NOT NULL,
    dirty TEXT NOT NULL,
    profileId TEXT NOT NULL,
    profileName TEXT NOT NULL,
    cli TEXT NOT NULL,
    verdict TEXT NOT NULL,
    summary TEXT NOT NULL,
    findings TEXT NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_agent_reviews ON agent_reviews(projectId, commitHash);
  CREATE TABLE IF NOT EXISTS agent_review_rules (
    projectId TEXT NOT NULL,
    pattern TEXT NOT NULL,
    profileId TEXT NOT NULL,
    PRIMARY KEY (projectId, pattern, profileId)
  );
  CREATE TABLE IF NOT EXISTS agent_project_roles (
    projectId TEXT NOT NULL,
    role TEXT NOT NULL,
    profileId TEXT NOT NULL,
    PRIMARY KEY (projectId, role)
  );
  CREATE TABLE IF NOT EXISTS agent_duels (
    id TEXT PRIMARY KEY,
    projectId TEXT NOT NULL,
    title TEXT NOT NULL,
    kept INTEGER,
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS agent_duel_runs (
    duelId TEXT NOT NULL,
    slot INTEGER NOT NULL,
    projectId TEXT NOT NULL,
    profileName TEXT NOT NULL,
    cli TEXT NOT NULL,
    sessionId TEXT NOT NULL,
    worktreePath TEXT NOT NULL,
    branch TEXT NOT NULL,
    PRIMARY KEY (duelId, slot)
  );
  CREATE TABLE IF NOT EXISTS agent_session_goals (
    sessionId TEXT PRIMARY KEY,
    projectId TEXT,
    doneWhen TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS agent_resume_notes (
    sessionId TEXT PRIMARY KEY,
    projectId TEXT,
    note TEXT NOT NULL
  );
`;

/** What a project has in these tables, by its projectId. */
export const QUALITY_OF_PROJECT = ['agent_reviews', 'agent_review_rules', 'agent_project_roles', 'agent_duels', 'agent_duel_runs', 'agent_session_goals', 'agent_resume_notes'];

export function createQualityTables(db: Database.Database): void {
  db.exec(SCHEMA);
}

/** An agent that is deleted leaves its rules and roles; its verdicts and tries keep its name. */
export function deleteQualityOfAgent(db: Database.Database, profileId: string): void {
  for (const table of ['agent_review_rules', 'agent_project_roles']) db.prepare<[string]>(`DELETE FROM ${table} WHERE profileId = ?`).run(profileId);
}
