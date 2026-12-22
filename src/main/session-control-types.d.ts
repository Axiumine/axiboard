// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What session-control.ts (a session's tools) and session-control-read.ts (the
// ones that list and read) both take from the app: the rows of the database, of
// the projects and of the live sessions, as far as they are read there.
import type { LiveSessionState } from './session-control-live';

export type Cli = 'claude' | 'codex' | 'opencode';

/** db.js's meta of a session. */
export interface SessionMeta {
  name?: string | null;
  squadId?: string | null;
  squadName?: string | null;
  launchedBy?: string | null;
  projectId?: string | null;
  trackId?: string | null;
  starred?: number | null;
  starTint?: number | null;
  pinRank?: number | null;
  archived?: number | null;
  /** The scheduled task that started it. */
  scheduleId?: string | null;
}

/** The session-states.js entry of a live session, as this module reads it. */
export interface ControlLiveState extends LiveSessionState {
  sessionId: string;
  type?: string;
  projectPath: string;
  runtime?: Cli;
  projectId?: string | null;
  trackId?: string | null;
}

/** A session's row, as list_sessions shows it: from db.js's cache, or from the app's project rows. */
export interface SessionRow {
  sessionId: string;
  name?: string | null;
  squadName?: string | null;
  launchedBy?: string | null;
  aiTitle?: string | null;
  summary?: string | null;
  firstPrompt?: string | null;
  runtime?: string | null;
  projectPath?: string | null;
  trackId?: string | null;
  starred?: number | null;
  archived?: number | boolean | null;
  modified?: string | number | Date | null;
}

export interface CachedSession {
  aiTitle?: string | null;
  summary?: string | null;
  firstPrompt?: string | null;
  runtime?: string | null;
  projectPath?: string | null;
  modified?: string | number | Date | null;
}

/** A row of projects.listProjectSessions. */
export interface ProjectSessionRow extends SessionRow {
  projectId?: string | null;
  type?: string;
}

export interface Project {
  id: string;
  name: string;
  root: string;
  status?: string;
  defaultCwd?: string | null;
}

export interface Track {
  id: string;
  name: string;
  cwd?: string | null;
  cli?: string | null;
  status?: string | null;
}

export interface ProjectFolder {
  path: string;
  mode?: string;
}
