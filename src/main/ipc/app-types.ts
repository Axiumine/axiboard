// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app's IPC handlers (app.ts and the app-*.ts beside it) are handed by main.js.

import type { App, BrowserWindow, Clipboard } from 'electron';
import type { Dialogs } from './handler-types';
import type * as FsModule from 'fs';
import type * as NodePty from 'node-pty';
import type * as OsModule from 'os';
import type * as PathModule from 'path';
import type { AppUpdates } from '../app-updates';
import type { ClaudeAccounts } from '../claude-accounts';
import type * as ClaudeAuthModule from '../claude-auth';
import type * as CodexAuthModule from '../codex-auth';
import type { createLicenseDocuments } from '../license-documents';
import type * as OpenedFilesModule from '../opened-files';
import type * as PlansSourceModule from '../plans-source';
import type * as ShellProfilesModule from '../shell-profiles';
import type * as StatsRefreshModule from '../stats-refresh';

/** The opened files as the setting keeps them (opened-files.ts). */
type OpenedFilesState = ReturnType<typeof OpenedFilesModule.normalizeOpenedFiles>;

/** The global settings these handlers read. */
export interface GlobalSettings {
  hiddenProjects?: string[];
  shellProfile?: string | null;
  [key: string]: unknown;
}

/** A .md file found by scanMdFiles. */
export interface MdFile {
  filename: string;
  filePath: string;
  modified: string;
}

export interface AppDeps {
  claudeAccounts: Pick<ClaudeAccounts, 'has' | 'configDir' | 'statsFile' | 'each' | 'ids' | 'dir' | 'label' | 'plansDir' | 'projectsRoots'>;
  claudeAccountPrefix: typeof ShellProfilesModule.claudeAccountPrefix;
  app: Pick<App, 'getVersion'>;
  appUpdates: Pick<AppUpdates, 'state' | 'check' | 'download' | 'install'>;
  BrowserWindow: Pick<typeof BrowserWindow, 'fromWebContents'>;
  CLAUDE_DIR: string;
  cleanPtyEnv: Record<string, string | undefined>;
  clipboard: Pick<Clipboard, 'writeText'>;
  codexAuth: Pick<typeof CodexAuthModule, 'fetchAndTransformUsage'>;
  console: Pick<Console, 'error'>;
  dbModule: {
    getSlugSessions(): Parameters<typeof PlansSourceModule.linkPlans>[1];
    listProjects(): Parameters<typeof PlansSourceModule.projectResolver>[0];
  };
  DEFAULT_HARNESS: string;
  deleteSearchType(type: string): unknown;
  deriveProjectPath(folderPath: string, folder: string): string | null | undefined;
  describeOpenedFilesState(): Promise<object>;
  dialog: Pick<Dialogs, 'showMessageBox'>;
  fetchAndTransformUsage: typeof ClaudeAuthModule.fetchAndTransformUsage;
  folderToShortPath(folder: string): string;
  fs: Pick<typeof FsModule, 'existsSync' | 'readFileSync' | 'writeFileSync' | 'readdirSync' | 'statSync'>;
  getSetting(key: 'global'): GlobalSettings | null | undefined;
  harnessEnabled(id: string): boolean;
  indexOpenedFiles(state: OpenedFilesState): unknown;
  licenseDocuments: ReturnType<typeof createLicenseDocuments>;
  linkPlans: typeof PlansSourceModule.linkPlans;
  log: { error(...args: unknown[]): void; warn(...args: unknown[]): void };
  mainWindow: BrowserWindow | null;
  openedFiles: typeof OpenedFilesModule;
  os: Pick<typeof OsModule, 'homedir'>;
  path: Pick<typeof PathModule, 'join' | 'basename' | 'resolve' | 'sep'>;
  PLANS_DIR: string;
  projectResolver: typeof PlansSourceModule.projectResolver;
  projects: { projectForCwd(cwd: string | null | undefined, rows?: PlansSourceModule.PlanProjectRow[] | null): PlansSourceModule.PlanProjectRow | null | undefined };
  PROJECTS_DIR: string;
  pty: { spawn(file: string, args: string[], options: unknown): NodePty.IPty };
  readOpenedFilesState(): OpenedFilesState;
  readPlans: typeof PlansSourceModule.readPlans;
  refreshStatsCache: typeof StatsRefreshModule.refreshStatsCache;
  resolveShell: typeof ShellProfilesModule.resolveShell;
  runStatsCommand: typeof StatsRefreshModule.runStatsCommand;
  saveOpenedFilesState(state: OpenedFilesState, options?: { reindex?: boolean }): Promise<object>;
  scanMdFiles(dir: string): MdFile[];
  SETTING_DEFAULTS: { shellProfile?: string | null };
  shellArgs: typeof ShellProfilesModule.shellArgs;
  STATS_CACHE_PATH: string;
  upsertSearchEntries(entries: Array<{ id: string; type: string; folder: string | null; title: string; body: string }>): unknown;
}
