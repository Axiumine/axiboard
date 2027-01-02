// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What some window.api calls answer, as far as the pages read it: scheduled tasks, squads, access from the phone,
// preload files, language servers and a session's messages. types.d.ts names them; the views take them from here.

/** A schedule row (main's schedules.json), as far as the renderer reads it. */
export interface Schedule {
  id: string;
  name: string;
  prompt?: string;
  every?: string;
  atHour?: number | null;
  atMinute?: number | null;
  weekday?: number | null;
  cron?: string | null;
  runAt?: string | null;
  enabled?: boolean;
  catchUp?: boolean;
  projectId?: string | null;
  trackId?: string | null;
  cwd?: string | null;
  cli?: string | null;
  sourceFile?: string | null;
  lastRunAt?: string | null;
  sessionConfig?: Record<string, Record<string, unknown>>;
  /** The agent it runs as; its name is null once the agent is deleted. */
  agentProfileId?: string;
  agentName?: string | null;
  /** Why its permissions are not the agent's of today. */
  agentNote?: 'session' | 'wider';
  /** What must have changed for a repeating task to start; null when it starts every time. */
  condition?: ScheduleCondition | null;
  /** The last check of the condition, and what it said. */
  lastCheck?: { at: string; text: string } | null;
  /** The user let it start by itself in Bypass, for what it waits for now. */
  bypassAllowed?: boolean;
  /** The checks that did not start it, the latest first. */
  skips?: { at: string; text: string; times: number }[];
  /** It has a condition and Settings › Features › Conditions is off: it does not start. */
  conditionsOff?: boolean;
  [key: string]: unknown;
}

/** Any one of these being new starts the task. */
export interface ScheduleCondition {
  commits: boolean;
  checks: boolean;
  pulls: boolean;
  /** A command whose output changes, or null. */
  command: string | null;
}

/** What test-schedule-check answers. */
export interface ScheduleCheckAnswer {
  error?: string;
  starts?: boolean;
  lines?: string[];
}

/** What main sends when a schedule is due (and resolve-schedule-launch answers). */
export interface ScheduleLaunch {
  error?: string;
  schedule?: Schedule;
  target?: { projectPath: string; projectId?: string | null; trackId?: string | null; [key: string]: unknown };
  runtime?: string;
}

/** Where a schedule's session would start, and its CLI: what its dialog shows the settings of. */
export interface ScheduleContext {
  error?: string;
  target: { projectPath: string };
  runtime?: string;
}

/** One CLI of the harness registry. */
export interface HarnessAnswer {
  id: string;
  label: string;
  enabled?: boolean;
}

/** What start-squad answers: the sessions that started, and what did not. */
export interface SquadResult {
  sessions?: unknown[];
  error?: string;
}

/** One way in from the Internet (Cloudflare, ngrok). */
export interface RemoteTunnel {
  configured?: boolean;
  error?: string;
  url?: string;
  running?: boolean;
  hostname?: string;
}

/** The state of the access from the phone. */
export interface RemoteStatus {
  enabled: boolean;
  running: boolean;
  port: number | null;
  error: string | null;
  clients: { id: string }[];
  paired?: number;
  tunnels?: Record<string, RemoteTunnel> | undefined;
}

export interface RemoteDevice {
  id: string;
  name: string;
  pairedAt: number;
  lastSeenAt?: number;
}

/** A pairing code, or why there is none. */
export interface RemotePairingAnswer {
  error?: string;
  qrSvg: string;
  link?: string;
  linkCopied?: boolean;
  expiresAt: number;
  addresses: string[];
  port: number;
  routes?: Record<string, string>;
}

/** What setting a tunnel up, or removing it, answers. */
export interface RemoteTunnelAnswer {
  error?: string;
  status?: Record<string, RemoteTunnel>;
}

/** What main knows of a folder's local.sh. */
export interface EnvFileAnswer {
  path: string;
  exists?: boolean;
  filePath?: string;
  gitIgnored?: boolean;
}

/** One language server as lsp/project-servers.js reports it for a project. */
export interface LanguageServerRow {
  id: string;
  label: string;
  languages: string[];
  command: string;
  path?: string;
  install: string;
  installed: boolean;
  enabled: boolean;
  runsProjectCode?: boolean;
  weight?: string;
  found?: { extensions?: Record<string, number> } | null;
}

export interface LocalCommand {
  cmd: string;
  output: string;
}

/** A line of a session's transcript, as read-session-jsonl gives it. */
export interface JsonlEntry {
  type?: string;
  subtype?: string;
  role?: string;
  timestamp?: string;
  message?: { content?: unknown };
  content?: unknown;
  customTitle?: string;
  durationMs?: number;
  data?: unknown;
  _localCmd?: LocalCommand;
}

export interface TranscriptReply {
  error?: string;
  entries?: JsonlEntry[];
}
