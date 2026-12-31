// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The IPC handlers of the Claude accounts (claude-accounts.ts): the known ones
// and the one of a session, for the status bar, the Stats, the menus and a
// phone; and adding or forgetting a folder, for the app's windows and a phone.
// Choosing one with a dialog is the windows' alone.

import path from 'path';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import { agentLaunches } from '../agents/agent-launch';
import type { ClaudeAccounts } from '../claude-accounts';
import type { Checked, Dialogs, IpcMainLike } from './handler-types';
import { isObject } from '../../common/unknown-values';

/** A running session, as these handlers read it. */
interface LiveSession {
  isPlainTerminal?: boolean;
  runtime?: string | null;
  projectPath?: string;
  claudeAccount?: string;
}

export interface ClaudeAccountsDeps {
  accounts: ClaudeAccounts;
  DEFAULT_HARNESS: string;
  /** The running session behind an id, or null. */
  liveSession: Checked<(sessionId: string) => LiveSession | null>;
  liveSessions: () => Iterable<LiveSession>;
  getCachedSession: Checked<(sessionId: string) => { folder?: string | null; runtime?: string | null } | null | undefined>;
  frontSessionId: string | null;
  /** The schedules, with the options each CLI starts with. */
  listSchedules: () => ({ name?: string; sessionConfig?: Record<string, unknown> | null } | null)[];
  /** The keys of the folders in the sessions' index, and what takes one out of it (its sessions and their search). */
  indexedFolders: () => Iterable<string>;
  removeIndexedFolder: Checked<(folder: string) => void>;
  listProjects: () => { name?: string; claudeConfigDir?: string | null }[];
  /** An account was added or forgotten. */
  accountsChanged: () => void;
  BrowserWindow: { fromWebContents(contents: unknown): BrowserWindow | null };
  mainWindow: BrowserWindow | null;
  dialog: Pick<Dialogs, 'showOpenDialog'>;
  homedir: string;
}

/** The account a session is on, and whether it is still to be told. */
interface Account {
  current: string;
  pending: boolean;
}

/** The account of a running session: `own` for a terminal and for a session of another CLI. */
function liveAccount(session: LiveSession, own: Account, harness: string): Account {
  if (session.isPlainTerminal || (session.runtime || harness) !== harness) return own;
  return session.claudeAccount ? { current: session.claudeAccount, pending: false } : { current: own.current, pending: true };
}

/**
 * The account of a session: `current`, and `pending` while a session that has
 * just started has not told it yet. A session of another CLI, a terminal or no
 * session has the app's own.
 */
export function accountOf(deps: Pick<ClaudeAccountsDeps, 'accounts' | 'DEFAULT_HARNESS' | 'liveSession' | 'getCachedSession'>, sessionId: unknown): Account {
  const { accounts, DEFAULT_HARNESS, liveSession, getCachedSession } = deps;
  const own = { current: accounts.fallback(), pending: false };
  if (typeof sessionId !== 'string' || !sessionId) return own;
  const session = liveSession(sessionId);
  if (session) return liveAccount(session, own, DEFAULT_HARNESS);
  const row = getCachedSession(sessionId);
  if (!row || (row.runtime || DEFAULT_HARNESS) !== DEFAULT_HARNESS) return own;
  return { current: accounts.idOfFolder(row.folder), pending: false };
}

export function register(ipcMain: IpcMainLike, get: () => ClaudeAccountsDeps): void {
  ipcMain.handle('get-claude-accounts', (_event: unknown, sessionId: unknown, cwd: unknown) => {
    const deps = get();
    return {
      accounts: deps.accounts.list(),
      // No session named: the one in front in the main window (the Stats in a window of their own).
      ...accountOf(deps, sessionId === undefined ? deps.frontSessionId : sessionId),
      // What "Automatic" led to the last time, in this folder.
      lastUsed: typeof cwd === 'string' ? deps.accounts.lastUsedIn(cwd) : undefined,
    };
  });

  ipcMain.handle('add-claude-folder', (_event: unknown, folder: unknown, confirmed: unknown) => {
    const { accounts, accountsChanged } = get();
    const result = accounts.add(folder, { confirmed: confirmed === true });
    if (result.ok && result.added) accountsChanged();
    return result;
  });

  ipcMain.handle('forget-claude-folder', (_event: unknown, id: string) => {
    const { accounts, liveSessions, listProjects, listSchedules, indexedFolders, removeIndexedFolder, accountsChanged } = get();
    if (!accounts.has(id) || id === accounts.fallback() || accounts.configDir(id) === null) return { ok: false, error: 'This folder cannot be forgotten' };
    const project = listProjects().find((p) => p.claudeConfigDir === id);
    if (project) return { ok: false, error: `The project ${project.name} uses it. Choose another account there first.` };
    const schedule = listSchedules().find((s) => Object.values(s?.sessionConfig || {}).some((options) => isObject(options) && options.claudeConfigDir === id));
    if (schedule) return { ok: false, error: `The scheduled task ${schedule.name} uses it. Choose another account there first.` };
    const agent = agentLaunches.accountUser(id);
    if (agent !== null) return { ok: false, error: `The agent ${agent} uses it. Choose another account there first.` };
    if ([...liveSessions()].some((session) => session.claudeAccount === id)) return { ok: false, error: 'A running session uses it. Stop it first.' };
    // Its conversations leave the list: resuming one would bring the account back.
    const folders = [...indexedFolders()].filter((folder) => path.isAbsolute(folder) && accounts.idOfFolder(folder) === id);
    accounts.forget(id);
    for (const folder of folders) removeIndexedFolder(folder);
    accountsChanged();
    return { ok: true };
  });

  // Only a folder's path comes back: it is added once the user confirms it.
  ipcMain.handle('choose-claude-folder', async (event: IpcMainInvokeEvent) => {
    const { BrowserWindow, dialog, homedir, mainWindow } = get();
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender) || mainWindow, {
      // Claude's folders start with a dot.
      properties: ['openDirectory', 'createDirectory', 'showHiddenFiles'],
      title: 'Select a Claude folder',
      defaultPath: homedir,
    });
    return result.canceled || !result.filePaths.length ? null : result.filePaths[0];
  });
}
