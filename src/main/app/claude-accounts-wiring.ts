// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every Claude account of the computer as the app follows it: which one each running session has
// (app/claude-account-watch.ts), what changes when one is added or forgotten, and the handlers for
// the status bar, the Stats, the menus and the phones (ipc/claude-accounts.ts). Moved from main.ts
// unchanged.

import { BrowserWindow } from 'electron';
import type { BrowserWindow as BrowserWindowType } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { messageIn } from '../../common/unknown-values';
import { claudeFolderPath } from '../claude-accounts';
import type { createClaudeAccounts } from '../claude-accounts';
import type { sideQuestionReader } from '../side-questions';
import { encodeProjectPath } from '../encode-project-path';
import { register as registerClaudeAccounts } from '../ipc/claude-accounts';
import type { ClaudeAccountsDeps } from '../ipc/claude-accounts';
import type { Dialogs } from '../ipc/handler-types';
import { createAccountWatch } from './claude-account-watch';
import type { AccountWatchDeps } from './claude-account-watch';

interface ClaudeHomeDeps {
  createClaudeAccounts: typeof createClaudeAccounts;
  sideQuestionReader: typeof sideQuestionReader;
  getSetting: Parameters<typeof createClaudeAccounts>[0]['getSetting'];
  setSetting: Parameters<typeof createClaudeAccounts>[0]['setSetting'];
  PROJECTS_DIR: string;
  sideQuestionsChanged: () => void;
}

/** Claude Code's own folders and files, every account of the computer, one for each CLAUDE_CONFIG_DIR, and the reader of the side questions. */
export function createClaudeHome({ createClaudeAccounts, sideQuestionReader, getSetting, setSetting, PROJECTS_DIR, sideQuestionsChanged }: ClaudeHomeDeps) {
  const PLANS_DIR = path.join(os.homedir(), '.claude', 'plans');
  const CLAUDE_DIR = path.join(os.homedir(), '.claude');
  const STATS_CACHE_PATH = path.join(CLAUDE_DIR, 'stats-cache.json');
  const PROMPT_HISTORY_PATH = path.join(CLAUDE_DIR, 'history.jsonl');
  const claudeAccounts = createClaudeAccounts({ getSetting, setSetting, defaultProjectsDir: PROJECTS_DIR });
  /** The plans folder of each Claude account, ~/.claude's first. */
  const claudePlanDirs = () => claudeAccounts.each((id) => claudeAccounts.plansDir(id)).map((entry) => entry.path);
  // A side question changes no transcript: the open chats are told to read again.
  const sideQuestions = sideQuestionReader(() => claudeAccounts.each((id) => (id === 'default' ? PROMPT_HISTORY_PATH : claudeAccounts.historyFile(id))).map((entry) => entry.path), sideQuestionsChanged);
  return { CLAUDE_DIR, PLANS_DIR, STATS_CACHE_PATH, claudeAccounts, claudePlanDirs, sideQuestions };
}

export interface ClaudeAccountsWiringDeps {
  ipcMain: Parameters<typeof registerClaudeAccounts>[0];
  claudeAccounts: ClaudeAccountsDeps['accounts'];
  PROJECTS_DIR: string;
  DEFAULT_HARNESS: string;
  activeSessions: AccountWatchDeps['activeSessions'] & ReadonlyMap<string, { exited?: boolean }>;
  liveSession: ClaudeAccountsDeps['liveSession'];
  claudeConfigDir: AccountWatchDeps['claudeConfigDir'];
  getCachedSession: ClaudeAccountsDeps['getCachedSession'];
  dbModule: {
    listProjects: ClaudeAccountsDeps['listProjects'];
    listSchedules: ClaudeAccountsDeps['listSchedules'];
    getAllFolderMeta: () => Map<string, unknown>;
    deleteCachedFolder: (folder: string) => void;
    deleteSearchFolder: (folder: string) => void;
  };
  notifyRendererProjectsChanged: (scope?: string) => void;
  restartProjectsWatcher: () => void;
  reconcileCacheFromFilesystem: () => void;
  emit: (channel: string, ...args: unknown[]) => void;
  log: AccountWatchDeps['log'];
  frontSessionId: () => string | null;
  mainWindow: () => BrowserWindowType | null;
  dialog: Pick<Dialogs, 'showOpenDialog'>;
}

/** An account was added or forgotten: its conversations come or go, and the windows read the list again. */
function accountsChangedOf({ notifyRendererProjectsChanged, restartProjectsWatcher, reconcileCacheFromFilesystem, log, emit }: ClaudeAccountsWiringDeps) {
  return function claudeAccountsChanged() {
    notifyRendererProjectsChanged('sessions');
    restartProjectsWatcher();
    try {
      reconcileCacheFromFilesystem();
    } catch (err) {
      log.error('[claude-account]', messageIn(err));
    }
    emit('claude-accounts-changed', null);
  };
}

function registerAccountHandlers(deps: ClaudeAccountsWiringDeps, accountsChanged: () => void): void {
  const { ipcMain, claudeAccounts, DEFAULT_HARNESS, activeSessions, liveSession, getCachedSession, dbModule, frontSessionId, mainWindow, dialog } = deps;
  registerClaudeAccounts(ipcMain, () => ({
    accounts: claudeAccounts,
    DEFAULT_HARNESS,
    frontSessionId: frontSessionId(),
    liveSession,
    liveSessions: () => [...activeSessions.values()].filter((s) => !s.exited),
    getCachedSession,
    listProjects: dbModule.listProjects,
    listSchedules: dbModule.listSchedules,
    indexedFolders: () => dbModule.getAllFolderMeta().keys(),
    removeIndexedFolder: (folder: string) => {
      dbModule.deleteCachedFolder(folder);
      dbModule.deleteSearchFolder(folder);
    },
    accountsChanged,
    BrowserWindow,
    mainWindow: mainWindow(),
    dialog,
    homedir: os.homedir(),
  }));
}

export function createClaudeAccountsWiring(deps: ClaudeAccountsWiringDeps) {
  const { claudeAccounts, PROJECTS_DIR, DEFAULT_HARNESS, activeSessions, claudeConfigDir, emit, log } = deps;
  /** The transcripts of a Claude project folder, by its key (claude-accounts.ts). */
  function transcriptsIn(folder: string): Set<string> {
    try {
      return new Set(fs.readdirSync(claudeFolderPath(PROJECTS_DIR, folder)).filter((f) => f.endsWith('.jsonl')));
    } catch {
      return new Set();
    }
  }
  const claudeAccountsChanged = accountsChangedOf(deps);
  // Which account each running Claude session has.
  const accountWatch = createAccountWatch(() => ({
    accounts: claudeAccounts,
    DEFAULT_HARNESS,
    activeSessions,
    claudeConfigDir,
    encodeProjectPath,
    transcriptsIn,
    emit,
    accountAdded: claudeAccountsChanged,
    setTimeout,
    platform: process.platform,
    log,
  }));
  registerAccountHandlers(deps, claudeAccountsChanged);
  return { accountWatch };
}
