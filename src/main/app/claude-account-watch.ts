// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Finds out which Claude account each session runs with. The folder comes from
// the user's own shell files, the project's local.sh or the command in front
// of Claude, so no one knows it before Claude runs: it is read from the
// environment of the Claude process (process-monitor.ts), a moment after the
// session starts or is picked up again.

import type { ClaudeAccounts } from '../claude-accounts';
import { messageIn } from '../../common/unknown-values';

/** The session fields this module reads and writes. */
export interface AccountSession {
  pty?: { pid?: number | null } | null;
  exited?: boolean;
  isPlainTerminal?: boolean;
  runtime?: string | null;
  projectPath?: string;
  projectFolder?: string | null;
  knownJsonlFiles?: Set<string>;
  realSessionId?: string;
  /** The account it runs with, once known (claude-accounts.ts). */
  claudeAccount?: string;
  /** The account it was started for, when Axiboard chose it. */
  launchAccount?: string | null;
}

export interface AccountWatchDeps {
  accounts: ClaudeAccounts;
  DEFAULT_HARNESS: string;
  activeSessions: Map<string, AccountSession>;
  claudeConfigDir: (pid: number | null | undefined) => Promise<string | null | undefined>;
  encodeProjectPath: (projectPath: string) => string;
  /** The transcripts in a project folder, by its key. */
  transcriptsIn: (folder: string) => Set<string>;
  emit: (channel: string, ...args: unknown[]) => void;
  /** An account the app did not know. */
  accountAdded: (id: string) => void;
  setTimeout(fn: () => void, ms: number): { unref?(): void } | null | undefined;
  /** Windows does not let a process's environment be read. */
  platform: string;
  log: { info(...args: unknown[]): void; error(...args: unknown[]): void };
}

// A login shell can take seconds before it runs Claude.
const TRIES_MS = [1500, 1500, 2000, 3000, 5000, 8000, 10000];
// A command in front of it (a sign-in, a vault) may wait for the user: looked at now and then, until it ends.
const LATER_MS = 30000;

/** The id a session goes by: its real one, or the key it is kept under. */
function idOf(get: () => AccountWatchDeps, session: AccountSession): string | null {
  if (session.realSessionId) return session.realSessionId;
  for (const [id, other] of get().activeSessions) if (other === session) return id;
  return null;
}

/** The account is known: kept on the session and its project, and the window told. */
function settle(get: () => AccountWatchDeps, session: AccountSession, id: string, added: boolean): void {
  const { accounts, encodeProjectPath, transcriptsIn, emit, accountAdded, log } = get();
  session.claudeAccount = id;
  if (session.projectPath) {
    accounts.noteUsed(session.projectPath, id);
    // Its transcript is in that account's folder: a change of its id is looked for there (session-transitions.ts).
    const folder = accounts.folderKey(id, encodeProjectPath(session.projectPath));
    if (session.projectFolder !== folder) {
      session.projectFolder = folder;
      session.knownJsonlFiles = transcriptsIn(folder);
    }
  }
  const sessionId = idOf(get, session);
  if (added) {
    log.info(`[claude-account] a new account: ${accounts.label(id)}`);
    accountAdded(id);
  }
  if (sessionId) emit('claude-accounts-changed', sessionId);
}

export function createAccountWatch(get: () => AccountWatchDeps) {
  /** Find out the account of a session that has just started, or was picked up. */
  function watch(session: AccountSession): void {
    const { DEFAULT_HARNESS, platform } = get();
    if (session.isPlainTerminal || (session.runtime || DEFAULT_HARNESS) !== DEFAULT_HARNESS) return;
    let tries = 0;
    // Asked by a call: it may have ended while its folder was read.
    const gone = (): boolean => !!session.exited;
    const look = async (): Promise<void> => {
      if (gone()) return;
      const { accounts, claudeConfigDir, log } = get();
      try {
        const dir = await claudeConfigDir(session.pty?.pid);
        if (gone()) return;
        if (dir !== undefined) {
          const { id, added } = accounts.remember(dir);
          settle(get, session, id, added);
        } else if (platform !== 'win32') next();
        // It cannot be read: the account it was started for, or the app's own.
        else settle(get, session, session.launchAccount || accounts.fallback(), false);
      } catch (err) {
        log.error('[claude-account]', messageIn(err));
      }
    };
    const next = (): void => {
      const timer = get().setTimeout(() => {
        void look();
      }, TRIES_MS[tries++] ?? LATER_MS);
      timer?.unref?.();
    };
    next();
  }

  return { watch };
}
