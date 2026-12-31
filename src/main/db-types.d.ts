// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the database (db.ts) and what a caller gives to write one.

import type { SessionCacheRow } from './db-session-rows';

/** A value SQLite can store; `undefined` is what a caller leaves out of an optional field. */
type SqlValue = string | number | bigint | Buffer | null;
export type Bind = SqlValue | undefined;

export interface SessionMetaRow {
  sessionId: string;
  name: string | null;
  starred: number | null;
  archived: number | null;
  projectId: string | null;
  trackId: string | null;
  formerTrackName: string | null;
  scheduleId: string | null;
  scheduledAt: string | null;
  starTint: number | null;
  pinRank: number | null;
  launchedBy: string | null;
  squadId: string | null;
  squadName: string | null;
  controlTokenHash: string | null;
  opencodeText: number | null;
}

export interface SlugSessionRow {
  slug: string;
  sessionId: string;
  projectPath: string | null;
  created: string | null;
  modified: string | null;
  projectId: string | null;
  archived: number | null;
}

export interface CacheMetaRow {
  folder: string;
  projectPath: string | null;
  indexMtimeMs: number | null;
}

export interface SearchMapRow {
  rowid: number;
  folder: string | null;
}

export interface SearchHitRow {
  id: string;
  snippet: string;
}

export interface ProjectRow {
  id: string;
  name: string;
  slug: string;
  root: string;
  status: string;
  sharedBranch: number;
  branchName: string | null;
  created: string;
  modified: string;
  defaultCwd: string | null;
  claudeConfigDir: string | null;
  snoozedUntil: string | null;
  snoozedAt: string | null;
  starred: number | null;
  starRank: number | null;
  lspServers: string | null;
  icon: string | null;
  /** Where its plan is: 'files' until plan-migration.ts moved it, then 'db'. */
  planStore: string | null;
  planDatesSince: string | null; // plan-marks.ts
}

export interface ProjectFolderRow {
  projectId: string;
  path: string;
  mode: string;
  sourcePath: string | null;
  branch: string | null;
  sortOrder: number;
}

export interface TrackRow {
  id: string;
  projectId: string;
  name: string;
  cwd: string | null;
  cli: string | null;
  status: string;
  sortOrder: number;
  created: string;
}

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
  sessionConfig: string | null;
  agentProfileId?: string | null;
  agentApproval?: string | null;
}

/** A schedule as callers see it: the stored JSON of sessionConfig parsed. */
export type Schedule = Omit<ScheduleRow, 'sessionConfig'> & { sessionConfig: Record<string, unknown> };

export interface PlanLinkRow {
  id: number;
  projectId: string;
  file: string;
  itemText: string;
  sessionId: string;
  kind: string;
  at: string;
  /** The phase, item or todo (plan_entries.id); null for a link made while the plan was in files. */
  entryId: string | null;
}

/** What a caller may leave out of a row, or pass as null: every column but the key. */
type Loose<T> = { [K in keyof T]?: T[K] | null };

export type CachedSessionInput = Pick<SessionCacheRow, 'sessionId' | 'folder'> & Loose<Omit<SessionCacheRow, 'sessionId' | 'folder'>>;

export interface SearchEntryInput {
  id: string;
  type: string;
  folder?: string | null;
  title?: string | null;
  body?: string | null;
}

export interface ProjectInput {
  id: string;
  name: string;
  slug: string;
  root: string;
  status?: string | null;
  sharedBranch?: boolean | null;
  branchName?: string | null;
  created: string;
  modified: string;
}

export interface ProjectFolderInput {
  projectId: string;
  path: string;
  mode?: string | null;
  sourcePath?: string | null;
  branch?: string | null;
  sortOrder?: number | null;
}

export interface TrackInput {
  id: string;
  projectId: string;
  name: string;
  cwd?: string | null;
  cli?: string | null;
  status?: string | null;
  sortOrder?: number | null;
  created: string;
}

type ScheduleKey = 'id' | 'name' | 'prompt' | 'every' | 'created';
export type ScheduleInput = Pick<ScheduleRow, ScheduleKey> & Loose<Omit<ScheduleRow, ScheduleKey | 'enabled' | 'catchUp' | 'sessionConfig'>> & { enabled?: boolean | null; catchUp?: boolean | null; sessionConfig?: unknown };

export interface PlanLinkInput {
  projectId: string;
  file: string;
  itemText: string;
  sessionId: string;
  kind: string;
  at?: string | null;
  entryId?: string | null;
}

export interface SessionLaunchInput {
  launchedBy?: string | null;
  squadId?: string | null;
  squadName?: string | null;
}
