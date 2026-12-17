// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of cli-run-context.ts, which stays CommonJS for main.ts to require
// (an export there would make esbuild treat it as an ES module).

/** A session as the command catalog knows it (main.ts commandCatalogContext). */
interface CatalogContext {
  runtime: string;
  isPlainTerminal: boolean;
  projectPath: string | null;
}

interface SessionRow {
  runtime: string;
}

/** main.ts's own, under their names there. */
export interface CliRunDeps {
  activeSessions: { get(id: string): { realSessionId?: string | null } | undefined };
  claudeAccounts: { ids(): string[]; has(id: string): boolean; configDir(id: string): string | null };
  claudeAccountPrefix(shell: string, configDir: string | null): string;
  cleanPtyEnv: Record<string, string | undefined>;
  commandCatalog: { forSession(context: object): { version: unknown; entries: unknown[] } | null };
  commandCatalogContext(sessionId: string, hint: string | null): CatalogContext;
  effectiveShellProfileId(folder: string): string;
  getCachedSession(id: string): SessionRow | null | undefined;
  getMeta(id: string): { projectId?: string | null } | null | undefined;
  isTokenVar(name: string): boolean;
  isWslShell(shell: string): boolean;
  log: { warn(...args: unknown[]): void };
  ownedSession(id: string): { realSessionId?: string | null; claudeAccount?: string | null } | null;
  projects: {
    envFilesFor(projectId: string, folder: string): Promise<string[]>;
    launchContext(projectId: string, folder: string): { addDirs: string[]; env?: Record<string, string | undefined> } | null;
    claudeAccountOf(projectId: string): string | null;
  };
  resolveShell(profileId: string): { path: string; args?: string[] };
  /** The transcript worker: the entries at the end of a session's transcript. */
  transcripts: { recent(row: SessionRow, messages: number): Promise<{ entries: unknown[]; complete: boolean }> };
}

/** What a CLI run out of sight for a session needs. */
export interface CliRunContext {
  runtime: string;
  isPlainTerminal: boolean;
  projectPath: string;
  /** The folder's name. */
  project: string;
  /** The CLI's version, '' when it is not known. */
  version: string;
  /** The session's commands, skills and MCP servers; none for a plain terminal. */
  entries: unknown[];
  /** Reads the end of the session's transcript, as much of it as holds that many turns, when it has one. */
  readEntries: ((turns: number) => Promise<unknown[]>) | undefined;
  launch: { shell: string; extraArgs: string[]; envFiles: string[]; accountPrefix: string };
  env: Record<string, string>;
}

export interface CliRunContextModule {
  createCliRunContext(get: () => CliRunDeps): (sessionId: string, hint: string | null) => Promise<CliRunContext>;
}
