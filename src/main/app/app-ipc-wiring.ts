// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's handlers (ipc/app.ts): the clipboard, the unsaved-changes question, the plans, the
// stats and the CLIs' usage, the memories, the opened files, the app's version, the licences and
// the updater, and what they are handed of main.ts. Moved from main.ts unchanged.

import { app, BrowserWindow, clipboard, shell } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as pty from 'node-pty';
import { createLicenseDocuments } from '../license-documents';
import * as appPaths from '../app-paths';
import { register as registerApp } from '../ipc/app';
import type { AppDeps } from '../ipc/app';
import * as openedFiles from '../opened-files';
import { linkPlans, projectResolver, readPlans } from '../plans-source';
import { claudeAccountPrefix, resolveShell, shellArgs } from '../shell-profiles';
import { refreshStatsCache, runStatsCommand } from '../stats-refresh';
import { connectUsageSource } from '../usage-source';
import { SETTING_DEFAULTS } from './setting-defaults';

/** main.ts's own state the handlers read; the window and the licences are made or changed after this. */
export type AppIpcState = Pick<
  AppDeps,
  | 'appUpdates'
  | 'CLAUDE_DIR'
  | 'claudeAccounts'
  | 'cleanPtyEnv'
  | 'dbModule'
  | 'DEFAULT_HARNESS'
  | 'deleteSearchType'
  | 'deriveProjectPath'
  | 'describeOpenedFilesState'
  | 'dialog'
  | 'getSetting'
  | 'harnessEnabled'
  | 'log'
  | 'PLANS_DIR'
  | 'projects'
  | 'PROJECTS_DIR'
  | 'readOpenedFilesState'
  | 'saveOpenedFilesState'
  | 'STATS_CACHE_PATH'
  | 'upsertSearchEntries'
> & {
  /** Its promise is nobody's to wait for. */
  indexOpenedFiles: (state: Parameters<AppDeps['indexOpenedFiles']>[0]) => unknown;
};

export type AppIpcLate = Pick<AppDeps, 'mainWindow'>;

function folderToShortPath(folder: string): string {
  // Convert "-Users-me-dev-my-app" → "dev/my-app"
  const parts = folder.replace(/^-/, '').split('-');
  const meaningful = parts.filter(Boolean);
  return meaningful.slice(-2).join('/');
}

/** Scan a directory for .md files (non-recursive). Returns array of { filename, filePath, modified }. */
function scanMdFiles(dir: string) {
  const results: { filename: string; filePath: string; modified: string }[] = [];
  try {
    if (!fs.existsSync(dir)) return results;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      if (e.isFile() && e.name.endsWith('.md')) {
        const fp = path.join(dir, e.name);
        const content = fs.readFileSync(fp, 'utf8').trim();
        if (content) {
          const stat = fs.statSync(fp);
          results.push({ filename: e.name, filePath: fp, modified: stat.mtime.toISOString() });
        }
      }
    }
  } catch {
    /* a folder or a file that cannot be read adds nothing */
  }
  return results;
}

export function createAppIpc(ipcMain: Parameters<typeof registerApp>[0], state: AppIpcState, late: () => AppIpcLate): void {
  // The licences of the app and of what it ships, by the id of a document.
  const licenseDocuments = createLicenseDocuments({
    packaged: app.isPackaged,
    platform: process.platform,
    arch: process.arch,
    resourcesPath: process.resourcesPath,
    execDir: path.dirname(process.execPath),
    appDir: appPaths.appRoot,
    openPath: (file) => shell.openPath(file),
  });
  connectUsageSource({ getSetting: state.getSetting, env: state.cleanPtyEnv, version: app.getVersion(), log: state.log });
  registerApp(ipcMain, {
    ...state,
    licenseDocuments,
    app,
    BrowserWindow,
    clipboard,
    console,
    folderToShortPath,
    fs,
    linkPlans,
    openedFiles,
    os,
    path,
    projectResolver,
    pty,
    readPlans,
    refreshStatsCache,
    resolveShell,
    runStatsCommand,
    scanMdFiles,
    SETTING_DEFAULTS,
    shellArgs,
    claudeAccountPrefix,
    get mainWindow() {
      return late().mainWindow;
    },
  });
}
