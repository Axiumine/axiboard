// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the parts of the language server manager (manager.ts) share: its limits, and what one manager holds.

import type { ServerDef } from './servers';
import type { LocatedServer, Place, Session, SpawnFn } from './session';

export const IDLE_MS = 5 * 60 * 1000;
export const MAX_SERVERS = 6;
export const CRASH_LIMIT = 3;
export const CRASH_WINDOW_MS = 60 * 1000;
export const STOP_GRACE_MS = 2000;

export type Timer = ReturnType<typeof setTimeout>;
export type Opened = Session | 'not-installed' | 'too-many';

export interface ProjectServersLike {
  folderOf(filePath: string): Place | null | undefined;
  isEnabled(projectId: string, serverId: string): Promise<boolean>;
}

export interface LspUnavailable {
  unavailable: 'no-server' | 'switched-off' | 'outside-project' | 'off' | 'not-installed' | 'too-many';
  serverId?: string;
  label?: string;
  languageId?: string;
  projectId?: string;
  install?: string;
  command?: string;
}

export interface LspManagerOptions {
  projectServers: ProjectServersLike;
  locate: (server: ServerDef, context: { root: string; dataDir: string }) => Promise<LocatedServer | null | undefined>;
  send: (ownerId: number, channel: string, ...args: unknown[]) => void;
  log?: { info?: (message: string) => void; warn?: (message: string) => void };
  dataDir: string;
  isOn?: () => boolean;
  spawn?: SpawnFn;
  env?: () => Promise<NodeJS.ProcessEnv>;
  platform?: string;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
}

/** The state of one manager, with what it was given (the defaults filled in). */
export interface LspContext extends Required<LspManagerOptions> {
  sessions: Map<string, Session>; // sessionId → session
  opening: Map<string, Promise<Opened>>; // key → the start in progress
  nextId: number;
  logBudget: { minute: number; lines: number };
}
