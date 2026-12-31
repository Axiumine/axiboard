// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of the trials. A case and a result are of a project and go with it; all of it goes with its agent.
// "by" is a word of SQL: it is written between quotes.

import type Database from 'better-sqlite3';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS agent_trial_cases (
    id TEXT PRIMARY KEY,
    profileId TEXT NOT NULL,
    projectId TEXT NOT NULL,
    data TEXT NOT NULL,
    createdAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_agent_trial_cases ON agent_trial_cases(profileId, createdAt);
  CREATE TABLE IF NOT EXISTS agent_trial_runs (
    id TEXT PRIMARY KEY,
    profileId TEXT NOT NULL,
    kind TEXT NOT NULL,
    state TEXT NOT NULL,
    data TEXT NOT NULL,
    startedAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_agent_trial_runs ON agent_trial_runs(profileId, kind, startedAt);
  CREATE TABLE IF NOT EXISTS agent_trial_results (
    runId TEXT NOT NULL,
    profileId TEXT NOT NULL,
    projectId TEXT NOT NULL,
    data TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_agent_trial_results ON agent_trial_results(runId);
  CREATE TABLE IF NOT EXISTS agent_instruction_proposals (
    profileId TEXT PRIMARY KEY,
    instructions TEXT NOT NULL,
    "by" TEXT NOT NULL,
    sourceSessionId TEXT,
    at TEXT NOT NULL
  );
`;

/** The tables a deleted project takes its rows from. */
export const TRIALS_OF_PROJECT = ['agent_trial_cases', 'agent_trial_results'];

export function createTrialTables(db: Database.Database): void {
  db.exec(SCHEMA);
}

/** The agent is deleted: its cases, runs and proposal go. */
export function forgetTrials(db: Database.Database, profileId: string): void {
  for (const table of ['agent_trial_cases', 'agent_trial_runs', 'agent_trial_results', 'agent_instruction_proposals']) db.prepare<[string]>(`DELETE FROM ${table} WHERE profileId = ?`).run(profileId);
}
