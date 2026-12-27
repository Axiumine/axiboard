// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Claude Code's trust in the attached folders (claude-trust.ts). Attaching a folder to a project
// is the user's consent to Claude Code working there, so it is recorded once instead of Claude
// asking in every session. Moved from main.ts unchanged.

import fs from 'fs';
import type { BrowserWindow, MessageBoxOptions } from 'electron';
import { isObject } from '../../common/unknown-values';
import * as claudeTrust from '../claude-trust';
import type { ClaudeAccounts } from '../claude-accounts';
import type { ElectronMain } from '../main-types';

export interface FolderTrustDeps {
  claudeAccounts: ClaudeAccounts;
  listProjectFolders: (projectId: string) => { path: string }[];
  log: { info: (...args: unknown[]) => void; warn: (...args: unknown[]) => void };
  dialog: ElectronMain['dialog'];
}

/**
 * The config of each Claude account that has one, ~/.claude's always: the
 * user's answer about a folder is one, whatever account a session there has.
 */
function claudeConfigFiles({ claudeAccounts }: FolderTrustDeps): string[] {
  return claudeAccounts
    .each((id) => claudeAccounts.configFile(id))
    .filter(({ id, path: file }) => id === 'default' || fs.existsSync(file))
    .map((entry) => entry.path);
}

/** recordTrust or renewTrust of claude-trust.ts. */
type TrustWrite = (folders: string[], options: claudeTrust.TrustOptions) => Promise<claudeTrust.TrustResult>;

/** Record the trust in every account's config. Never throws. */
async function recordFolderTrust(deps: FolderTrustDeps, folders: string[], record: TrustWrite = claudeTrust.recordTrust): Promise<void> {
  const { log } = deps;
  for (const file of claudeConfigFiles(deps)) {
    const result = await record(folders, { file });
    if ('error' in result) log.warn(`[trust] could not record Claude Code's trust: ${result.error}`);
    else if (result.keys.length) log.info(`[trust] Claude Code now trusts ${result.keys.join(', ')}`);
  }
}

function question(untrusted: string[]): MessageBoxOptions {
  const shown = untrusted.slice(0, 8).map((d) => `• ${d}`);
  if (untrusted.length > shown.length) shown.push(`+ ${untrusted.length - shown.length} more`);
  return {
    type: 'question' as const,
    buttons: ['Trust and Start', 'Start Without Trusting'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
    message: untrusted.length === 1 ? 'Trust this attached folder for Claude Code?' : `Trust these ${untrusted.length} attached folders for Claude Code?`,
    detail: `${shown.join('\n')}\n\nClaude Code asks about attached folders it does not trust in every new session. Trusting them here records the answer once, as starting Claude Code in each folder and trusting it would, and the session starts without asking.`,
  };
}

async function askAndRecord(deps: FolderTrustDeps, win: BrowserWindow | null | undefined, dirs: string[]): Promise<void> {
  const perAccount = await Promise.all(claudeConfigFiles(deps).map((file) => claudeTrust.untrustedFolders(dirs, { file })));
  const untrusted = [...new Set(perAccount.flat())];
  if (!untrusted.length) return;
  const options = question(untrusted);
  const { response } = win && !win.isDestroyed() ? await deps.dialog.showMessageBox(win, options) : await deps.dialog.showMessageBox(options);
  if (response !== 0) return;
  await recordFolderTrust(deps, untrusted);
}

/** The paths of a project's attached folders; none when the database cannot be read. */
function folderPaths({ listProjectFolders }: FolderTrustDeps, projectId: string): string[] {
  try {
    return listProjectFolders(projectId).map((f) => f.path);
  } catch {
    return [];
  }
}

export function createFolderTrust(deps: FolderTrustDeps) {
  const { log } = deps;

  const projectFolderPaths = (projectId: string): string[] => folderPaths(deps, projectId);

  function trustFolders(folders: (string | null | undefined)[] | null | undefined) {
    const list = [...new Set((folders || []).filter((f): f is string => Boolean(f)))];
    if (!list.length) return;
    void recordFolderTrust(deps, list);
  }

  /** Wrap a handler taking a project id first: trust the folders it added to that project. */
  function trustingNewFolders<A extends unknown[], R>(fn: (id: string, ...args: A) => R) {
    return async (id: string, ...args: A): Promise<Awaited<R>> => {
      const before = new Set(projectFolderPaths(id));
      const result = await fn(id, ...args);
      if (!(isObject(result) && result.error)) trustFolders(projectFolderPaths(id).filter((p) => !before.has(p)));
      return result;
    };
  }

  // One question at a time: two sessions started together share the answer.
  let folderTrustQueue: Promise<unknown> = Promise.resolve();

  /**
   * Before a session with attached folders Claude Code does not trust yet, ask
   * once whether to trust them. Never blocks the launch on an error.
   */
  function confirmFolderTrust(win: BrowserWindow | null | undefined, dirs: string[]) {
    const run = folderTrustQueue.then(() => askAndRecord(deps, win, dirs)).catch((err: unknown) => log.warn('[trust] check failed', err));
    folderTrustQueue = run;
    return run;
  }

  /**
   * Before a session that another one or a schedule starts: the trust of the
   * folders attached to its project is recorded again (claude-trust.ts,
   * renewTrust), as attaching them was the user's yes. Never blocks the launch.
   */
  async function renewFolderTrust(projectId: string | null): Promise<void> {
    if (!projectId) return;
    await recordFolderTrust(deps, projectFolderPaths(projectId), claudeTrust.renewTrust);
  }

  return { projectFolderPaths, trustFolders, trustingNewFolders, confirmFolderTrust, renewFolderTrust, claudeConfigFiles: () => claudeConfigFiles(deps) };
}
