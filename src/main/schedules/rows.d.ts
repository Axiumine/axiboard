// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A scheduled task as its row stores it, and the database methods project-schedules.ts calls.

import type { CheckDatabase } from './check-store';

export interface ScheduleRow {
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
  runAt: string | null;
  cli: string | null;
  enabled: number;
  catchUp: number;
  sourceFile: string | null;
  lastRunAt: string | null;
  lastSessionId: string | null;
  created: string;
  sessionConfig: Record<string, unknown> | null;
  /** The agent it runs as, and what was approved for it (launch-policy.ts). */
  agentProfileId?: string | null;
  agentApproval?: string | null;
}

/** What a caller may leave out of a row, or pass as null: every column but the key. */
type Loose<T> = { [K in keyof T]?: T[K] | null };

type ScheduleKey = 'id' | 'name' | 'prompt' | 'every' | 'created';
export type ScheduleInput = Pick<ScheduleRow, ScheduleKey> & Loose<Omit<ScheduleRow, ScheduleKey | 'enabled' | 'catchUp' | 'sessionConfig'>> & { enabled?: boolean | null; catchUp?: boolean | null; sessionConfig?: unknown };

export type Patch = Record<string, unknown>;

/** The db.js methods the scheduled tasks call. */
export interface SchedulesDb {
  /** The open database, for the table of the conditions; a bare one of a test has none. */
  database?: CheckDatabase;
  getSetting?: (key: string) => Record<string, unknown> | null | undefined;
  getProject(id: string): { id: string; name: string; root: string; status: string; defaultCwd: string | null } | null;
  getTrack(id: string): { id: string; projectId: string; cwd: string | null; cli: string | null; status: string } | null;
  updateProject(id: string, patch: Patch): number;
  listSchedules(): ScheduleRow[];
  getSchedule(id: string): ScheduleRow | null;
  insertSchedule(row: ScheduleInput): void;
  updateSchedule(id: string, patch: Patch): number;
  deleteSchedule(id: string): void;
  getImportedScheduleFiles(): string[];
  importLegacySchedule(row: ScheduleInput): boolean;
  recordScheduleRun(scheduleId: string, sessionId: string, at: string): void;
}
