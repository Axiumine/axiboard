// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cases, the runs and the proposals of the trials, in the app's database (schema.ts).

import type Database from 'better-sqlite3';
import type { CalibrationRow, CalibrationRun, InstructionProposal, TrialCase, TrialResult, TrialRun, TrialState } from '../../../../shared/src/agent-trials';

/** What is kept of a run besides its results. */
export type TrialRunHead = Omit<TrialRun, 'results'>;
export type CalibrationHead = Omit<CalibrationRun, 'rows'>;

type Kind = 'trials' | 'calibration';
type DataRow = { data: string };

/** The runs of an agent that are kept, of each kind. */
const KEPT = 10;

const parsed = <T>(rows: readonly DataRow[]): T[] => rows.map(({ data }) => JSON.parse(data) as T);

export class TrialStore {
  readonly #db: Database.Database;

  /** The tables are made with the agents' own (agents/schema.ts). */
  constructor(db: Database.Database) {
    this.#db = db;
  }

  cases(profileId: string): TrialCase[] {
    return parsed(this.#db.prepare<[string], DataRow>('SELECT data FROM agent_trial_cases WHERE profileId = ? ORDER BY createdAt, id').all(profileId));
  }

  caseOf(id: string): TrialCase | null {
    const rows = this.#db.prepare<[string], DataRow>('SELECT data FROM agent_trial_cases WHERE id = ?').all(id);
    return parsed<TrialCase>(rows)[0] ?? null;
  }

  saveCase(one: TrialCase): void {
    this.#db.prepare<[string, string, string, string, string]>('INSERT OR REPLACE INTO agent_trial_cases (id, profileId, projectId, data, createdAt) VALUES (?, ?, ?, ?, ?)').run(one.id, one.profileId, one.projectId, JSON.stringify(one), one.createdAt);
  }

  removeCase(id: string): void {
    this.#db.prepare<[string]>('DELETE FROM agent_trial_cases WHERE id = ?').run(id);
  }

  /** Writes a run, and drops the oldest of its kind past those kept. */
  saveRun(kind: Kind, run: TrialRunHead | CalibrationHead): void {
    this.#db.prepare<[string, string, Kind, TrialState, string, string]>('INSERT OR REPLACE INTO agent_trial_runs (id, profileId, kind, state, data, startedAt) VALUES (?, ?, ?, ?, ?, ?)').run(run.id, run.profileId, kind, run.state, JSON.stringify(run), run.startedAt);
    this.#db.prepare<[string, Kind, number]>('DELETE FROM agent_trial_runs WHERE id IN (SELECT id FROM agent_trial_runs WHERE profileId = ? AND kind = ? ORDER BY startedAt DESC LIMIT -1 OFFSET ?)').run(run.profileId, kind, KEPT);
    this.#db.prepare<[string]>('DELETE FROM agent_trial_results WHERE profileId = ? AND runId NOT IN (SELECT id FROM agent_trial_runs)').run(run.profileId);
  }

  addResult(run: { id: string; profileId: string }, projectId: string, result: TrialResult | CalibrationRow): void {
    this.#db.prepare<[string, string, string, string]>('INSERT INTO agent_trial_results (runId, profileId, projectId, data) VALUES (?, ?, ?, ?)').run(run.id, run.profileId, projectId, JSON.stringify(result));
  }

  latestRun(profileId: string): TrialRun | null {
    const data = this.#latest(profileId, 'trials');
    if (data === null) return null;
    const head = JSON.parse(data) as TrialRunHead;
    return { ...head, results: this.resultsOf(head.id) };
  }

  latestCalibration(profileId: string): CalibrationRun | null {
    const data = this.#latest(profileId, 'calibration');
    if (data === null) return null;
    const head = JSON.parse(data) as CalibrationHead;
    return { ...head, rows: this.rowsOf(head.id) };
  }

  resultsOf(runId: string): TrialResult[] {
    return this.#results(runId);
  }

  rowsOf(runId: string): CalibrationRow[] {
    return this.#results(runId);
  }

  /** What was running when the app closed did not end. */
  failInterrupted(): void {
    const rows = this.#db.prepare<[], DataRow & { kind: Kind }>("SELECT kind, data FROM agent_trial_runs WHERE state = 'running'").all();
    for (const { kind, data } of rows) this.saveRun(kind, { ...(JSON.parse(data) as TrialRunHead), state: 'failed', error: 'Axiboard closed while it ran.' });
  }

  proposal(profileId: string): InstructionProposal | null {
    return this.#db.prepare<[string], InstructionProposal>('SELECT profileId, instructions, "by", sourceSessionId, at FROM agent_instruction_proposals WHERE profileId = ?').get(profileId) ?? null;
  }

  /** One proposal waits for an agent: a new one takes its place. */
  saveProposal(proposal: InstructionProposal): void {
    this.#db.prepare<[InstructionProposal]>('INSERT OR REPLACE INTO agent_instruction_proposals (profileId, instructions, "by", sourceSessionId, at) VALUES (@profileId, @instructions, @by, @sourceSessionId, @at)').run(proposal);
  }

  removeProposal(profileId: string): void {
    this.#db.prepare<[string]>('DELETE FROM agent_instruction_proposals WHERE profileId = ?').run(profileId);
  }

  #latest(profileId: string, kind: Kind): string | null {
    const row = this.#db.prepare<[string, Kind], DataRow>('SELECT data FROM agent_trial_runs WHERE profileId = ? AND kind = ? ORDER BY startedAt DESC, rowid DESC LIMIT 1').get(profileId, kind);
    return row?.data ?? null;
  }

  #results<T>(runId: string): T[] {
    return parsed(this.#db.prepare<[string], DataRow>('SELECT data FROM agent_trial_results WHERE runId = ?').all(runId));
  }
}
