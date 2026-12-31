// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shape every harness implements (harnesses/index.ts registers them).
//
// A "harness" is a CLI that drives a model and records its sessions on disk:
// `claude`, `codex`, `opencode`. Each one owns its transcript layout, its
// transcript format, and its launch flags; the rest of the app addresses them
// only through this interface.
//
// Note the name: `agent` already means a Claude *subagent* elsewhere in this
// codebase (session_cache.agentId, subagentType), so a harness is deliberately
// not called an agent.
//
// Types only: nothing here exists at run time.

/** When something last changed: an ISO time, or a number, which is compared for equality. */
type Stamp = string | number | null;

/** A session_cache row as the harnesses read and write it (db.ts maps the columns). */
export interface SessionRow {
  sessionId: string;
  folder: string;
  projectPath: string | null;
  /** The harness id; rows written before the column existed have none (Claude). */
  runtime?: string | null;
  sessionFile?: string | null;
  summary?: string | null;
  firstPrompt?: string | null;
  created?: string | null;
  modified?: string | null;
  /** Claude and Codex store the file's ISO mtime; OpenCode a numeric stamp. */
  fileMtime?: Stamp;
  messageCount?: number;
  textContent?: string;
  slug?: string | null;
  customTitle?: string | null;
  aiTitle?: string | null;
  firstTimestamp?: string | null;
  lastTimestamp?: string | null;
  headHash?: string | null;
  headTexts?: string | null;
  indexedBytes?: number | null;
  bytesRead?: number;
  [column: string]: unknown;
}

/** The options of a launch, as main.js and the session launchers pass them. */
export interface LaunchOptions {
  forkFrom?: string | null;
  initialPrompt?: string | null;
  appendSystemPrompt?: string | null;
  dangerouslySkipPermissions?: boolean;
  /** The agent of the session, set by main alone (agents/agent-launch.ts). */
  agentStart?: { file: string; pluginDir: string | null; readOnly: boolean };
  /** A read-only session, also one whose agent cannot be used any more and that has no `agentStart`. */
  agentReadOnly?: boolean;
  [option: string]: unknown;
}

export interface LaunchArgsInput {
  sessionId: string;
  isNew: boolean;
  options?: LaunchOptions | null;
  /** Claude only: the --settings of a session another one started, an object or the path of its file (launched-settings.js). */
  settings?: unknown;
}

/** A launch waiting for the CLI to tell which session id it took. */
export interface PendingLaunch {
  isNew?: boolean;
  forkFrom?: string | null;
  spawnedAt?: number;
  tag?: string | null;
  projectPath?: string | null;
  [field: string]: unknown;
}

/** What the terminal title (or a notification) says about the CLI's state. */
export type TitleState = 'busy' | 'idle' | 'attention';

/** One stamp of a session kept in a database rather than a file (OpenCode). */
export interface SessionStamp {
  sessionId: string;
  locator: unknown;
  /** ISO time for OpenCode; compared for equality only. */
  stamp: Stamp;
  size?: number;
}

export interface EntriesSince {
  entries: unknown[];
  cursor: number;
  reset: boolean;
}

export interface Harness {
  /** Matches session_cache.runtime. */
  readonly id: string;
  /** Display name. */
  readonly label: string;
  /** The executable name. */
  readonly binary: string;
  /** Namespace for its folder keys, or null for the default one. */
  readonly folderPrefix: string | null;
  /** Is one folder exactly one project (Claude) or many (Codex). */
  readonly groupsByProject: boolean;

  /** Is this harness usable on this machine. */
  available(): boolean;
  /** Directory holding all its transcripts. */
  sessionsRoot(): string;
  /** Folder keys under that root. */
  listFolders(): string[];
  /** Folder key → absolute directory. */
  folderPath(folder: string): string;
  folderForProject(projectPath: string): string | null;
  /** Absolute transcript paths in a folder directory. */
  listTranscripts(dir: string): string[];
  /** Transcript path → session id, without reading it. */
  sessionIdFromPath(file: string): string | null;
  /** Cached row → absolute transcript path. */
  transcriptPath(row: Partial<SessionRow>): string | null;
  deriveProjectPath: (folderPath: string) => string | null;
  /**
   * Transcript (or locator) → session row, or null. prev is optional cached
   * parser state; harnesses may ignore it.
   */
  readSessionFile(file: string, folder: string, projectPath: string | null, prev?: SessionRow | null): SessionRow | null;
  toViewerEntries(entries: unknown[] | null | undefined): unknown[];
  /** Argv after the binary. */
  buildLaunchArgs(input: LaunchArgsInput): string[];
  // Methods (not function properties): their parameters are checked
  // bivariantly, so each harness can name the exact signals it reads.
  needsIdDetection(launch: PendingLaunch): boolean;
  /** A transcript path (or OpenCode's session id) → what identifies the launch that wrote it. */
  readLaunchSignals(fileOrId: string): unknown;
  matchesLaunch(signals: unknown, launch: PendingLaunch): boolean;
  parseTitleState(title: unknown): TitleState | null;
  classifyNotification(message: unknown, title?: unknown): string | null;
  titleFromTerminal?(title: string): string | null;
  /** Whether the CLI set this title itself, which says that it has started (startup-watch.ts). */
  isOwnTitle?(title: string): boolean;
  /** The id a status record of the CLI's names the session by (session-signals.ts). */
  statusId?(id: string | null | undefined): unknown;

  /** Optional external title-index path. */
  titleIndexPath?(): string;
  /** Optional Map<sessionId, title> from that index. */
  readSessionTitles?(): Map<string, string | null> | null;

  // A harness that keeps its sessions in a database rather than one file each
  // (OpenCode) also exports the stamps the indexer would otherwise get from the
  // filesystem, and a reader for the viewer. Each is optional, and the file
  // path is used whenever one is missing.

  /** Is there still anything in this folder. */
  folderExists?(folder: string): boolean;
  /** A number that changes when the folder does (compared for equality, not order). */
  folderStamp?(folder: string): Stamp;
  /** The locator goes to readSessionFile in place of a path; the stamp is compared to fileMtime. */
  listSessionStamps?(folder: string): SessionStamp[];
  /** The stamp of a session now, null when gone. */
  sessionStamp?(row: Partial<SessionRow>): Stamp;
  /** Viewer entries written after an opaque numeric cursor. */
  readEntriesSince?(row: Partial<SessionRow>, cursor: number): EntriesSince;
  /** A mark that changes whenever the messages of a session kept in a database do. */
  messagesStamp?(row: Partial<SessionRow>): string;
}
