// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the quality tables (schema.ts) hold.

import type Database from 'better-sqlite3';
import type { AgentLandingRule, AgentReview, AgentReviewFinding } from '../../../common/ipc/agents-review-api';

export type StoredReview = Omit<AgentReview, 'stale'> & { projectId: string; folder: string };

export interface DuelRun {
  slot: number;
  profileName: string;
  cli: string;
  sessionId: string;
  worktreePath: string;
  branch: string;
}

export interface Duel {
  id: string;
  projectId: string;
  title: string;
  kept: number | null;
  createdAt: string;
  runs: DuelRun[];
}

type ReviewRow = Omit<StoredReview, 'findings' | 'commit'> & { findings: string; commitHash: string };

const reviewOf = ({ findings, commitHash, ...row }: ReviewRow): StoredReview => ({ ...row, commit: commitHash, findings: JSON.parse(findings) as AgentReviewFinding[] });

export class QualityStore {
  readonly #db: Database.Database;

  constructor(db: Database.Database) {
    this.#db = db;
  }

  addReview(review: StoredReview): void {
    const { findings, commit, ...row } = review;
    this.#db
      .prepare<[Omit<ReviewRow, never>]>(
        `INSERT INTO agent_reviews (id, projectId, folder, branch, commitHash, dirty, profileId, profileName, cli, verdict, summary, findings, at)
        VALUES (@id, @projectId, @folder, @branch, @commitHash, @dirty, @profileId, @profileName, @cli, @verdict, @summary, @findings, @at)`,
      )
      .run({ ...row, commitHash: commit, findings: JSON.stringify(findings) });
  }

  /** The newest first. */
  reviewsOfFolder(folder: string, limit = 20): StoredReview[] {
    return this.#db.prepare<[string, number], ReviewRow>('SELECT * FROM agent_reviews WHERE folder = ? ORDER BY at DESC, rowid DESC LIMIT ?').all(folder, limit).map(reviewOf);
  }

  /** The newest first. */
  reviewsOfCommit(projectId: string, commit: string): StoredReview[] {
    return this.#db.prepare<[string, string], ReviewRow>('SELECT * FROM agent_reviews WHERE projectId = ? AND commitHash = ? ORDER BY at DESC, rowid DESC').all(projectId, commit).map(reviewOf);
  }

  rules(projectId: string): AgentLandingRule[] {
    return this.#db.prepare<[string], AgentLandingRule>('SELECT pattern, profileId FROM agent_review_rules WHERE projectId = ? ORDER BY pattern, profileId').all(projectId);
  }

  setRules(projectId: string, rules: readonly AgentLandingRule[]): void {
    const add = this.#db.prepare<[string, string, string]>('INSERT OR IGNORE INTO agent_review_rules (projectId, pattern, profileId) VALUES (?, ?, ?)');
    this.#db.transaction(() => {
      this.#db.prepare<[string]>('DELETE FROM agent_review_rules WHERE projectId = ?').run(projectId);
      for (const { pattern, profileId } of rules) add.run(projectId, pattern, profileId);
    })();
  }

  roles(projectId: string): Record<string, string> {
    const rows = this.#db.prepare<[string], { role: string; profileId: string }>('SELECT role, profileId FROM agent_project_roles WHERE projectId = ?').all(projectId);
    return Object.fromEntries(rows.map(({ role, profileId }) => [role, profileId]));
  }

  setRole(projectId: string, role: string, profileId: string | null): void {
    if (profileId === null) this.#db.prepare<[string, string]>('DELETE FROM agent_project_roles WHERE projectId = ? AND role = ?').run(projectId, role);
    else this.#db.prepare<[string, string, string]>('INSERT OR REPLACE INTO agent_project_roles (projectId, role, profileId) VALUES (?, ?, ?)').run(projectId, role, profileId);
  }

  addDuel({ runs, ...duel }: Duel): void {
    this.#db.prepare<[Omit<Duel, 'runs'>]>('INSERT INTO agent_duels (id, projectId, title, kept, createdAt) VALUES (@id, @projectId, @title, @kept, @createdAt)').run(duel);
    const add = this.#db.prepare<[DuelRun & { duelId: string; projectId: string }]>('INSERT INTO agent_duel_runs (duelId, slot, projectId, profileName, cli, sessionId, worktreePath, branch) VALUES (@duelId, @slot, @projectId, @profileName, @cli, @sessionId, @worktreePath, @branch)');
    for (const run of runs) add.run({ ...run, duelId: duel.id, projectId: duel.projectId });
  }

  duel(id: string): Duel | null {
    const duel = this.#db.prepare<[string], Omit<Duel, 'runs'>>('SELECT id, projectId, title, kept, createdAt FROM agent_duels WHERE id = ?').get(id);
    if (!duel) return null;
    const runs = this.#db.prepare<[string], DuelRun>('SELECT slot, profileName, cli, sessionId, worktreePath, branch FROM agent_duel_runs WHERE duelId = ? ORDER BY slot').all(id);
    return { ...duel, runs };
  }

  duelOfSession(sessionId: string): Duel | null {
    const row = this.#db.prepare<[string], { duelId: string }>('SELECT duelId FROM agent_duel_runs WHERE sessionId = ?').get(sessionId);
    return row ? this.duel(row.duelId) : null;
  }

  keep(duelId: string, slot: number): void {
    this.#db.prepare<[number, string]>('UPDATE agent_duels SET kept = ? WHERE id = ?').run(slot, duelId);
  }

  setGoal(sessionId: string, projectId: string | null, doneWhen: string): void {
    this.#db.prepare<[string, string | null, string]>('INSERT OR REPLACE INTO agent_session_goals (sessionId, projectId, doneWhen) VALUES (?, ?, ?)').run(sessionId, projectId, doneWhen);
  }

  goal(sessionId: string): string | null {
    return this.#db.prepare<[string], { doneWhen: string }>('SELECT doneWhen FROM agent_session_goals WHERE sessionId = ?').get(sessionId)?.doneWhen ?? null;
  }

  setResumeNote(sessionId: string, projectId: string | null, note: string): void {
    this.#db.prepare<[string, string | null, string]>('INSERT OR REPLACE INTO agent_resume_notes (sessionId, projectId, note) VALUES (?, ?, ?)').run(sessionId, projectId, note);
  }

  resumeNote(sessionId: string): string | null {
    return this.#db.prepare<[string], { note: string }>('SELECT note FROM agent_resume_notes WHERE sessionId = ?').get(sessionId)?.note ?? null;
  }

  dismissResumeNote(sessionId: string): void {
    this.#db.prepare<[string]>('DELETE FROM agent_resume_notes WHERE sessionId = ?').run(sessionId);
  }

  /** A conversation got its id: what was kept under the old one follows it. */
  rekey(oldId: string, newId: string): void {
    for (const table of ['agent_session_goals', 'agent_resume_notes', 'agent_duel_runs']) this.#db.prepare<[string, string]>(`UPDATE OR REPLACE ${table} SET sessionId = ? WHERE sessionId = ?`).run(newId, oldId);
  }
}
