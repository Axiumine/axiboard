// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session's launch, from a window, a phone, a schedule or another session
// (app/open-terminal.ts), with its helpers and the command guard's rules
// (app/open-terminal-launch.ts) and the shell it starts in. Moved from main.ts unchanged. The vm
// tests run the lines of these functions as they are (testing/), with main's values as globals.

import { BrowserWindow } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { encodeProjectPath } from '../encode-project-path';
import { readHead } from '../jsonl-scan';
import { followGuardRules, guardHooks, launchedClaudeSettings, settingsArgument, writeGuardRules } from '../launched-settings';
import { bypassLoopbackProxy } from '../pty-env';
import { findOpenSession, shouldBlockArchivedSession, shouldStartFresh } from '../session-launch';
import { isTokenVar, withoutToken } from '../session-mcp-config';
import * as shellEnv from '../shell-env';
import { claudeAccountPrefix, claudeConversationPrefix, envSourcePrefix, isWslShell, loopbackProxyPrefix, quoteArgvForShell, resolveShell, shellArgs, windowsToWslPath } from '../shell-profiles';
import { createTerminalActivity } from '../terminal-activity';
import { register as registerOpenTerminal } from './open-terminal';
import { createGuardRules, createLaunchHelpers } from './open-terminal-launch';
import type { LaunchHost, ShellSessionDeps } from './launch-types';
import type { LaunchErrorOptions } from '../main-types';

/** The startup files of a terminal, and the shell profile a session starts with. */
export function createShellSessions({ dataDir, getSetting, defaultProfile }: ShellSessionDeps) {
  // The startup files through which a terminal sources its environment files,
  // written into the data folder once per run (shell-env.ts).
  let shellEnvWrappers: ReturnType<typeof shellEnv.ensureWrappers> | null = null;
  function shellEnvWrapperDir() {
    if (!shellEnvWrappers) shellEnvWrappers = shellEnv.ensureWrappers(path.join(dataDir, 'shell-env'));
    return shellEnvWrappers;
  }

  /** The shell profile a session in `projectPath` starts with: the project's, the global one, the default. */
  function effectiveShellProfileId(projectPath: string | null | undefined) {
    const global = getSetting('global') || {};
    const project = projectPath ? getSetting(`project:${projectPath}`) || {} : {};
    let profileId = defaultProfile();
    if (global.shellProfile !== undefined && global.shellProfile !== null) profileId = global.shellProfile;
    if (project.shellProfile !== undefined && project.shellProfile !== null) profileId = project.shellProfile;
    return profileId;
  }
  return { shellEnvWrapperDir, effectiveShellProfileId };
}

function bootLaunchHelpers(host: LaunchHost) {
  const { getMeta, projects, log, activeSessions, sessionWindows, getCachedSession, state, sessionMcpDir, effectiveSettings } = host;
  // The helpers open-terminal uses for a session's launch (app/open-terminal-launch.ts).
  // main.ts's state is read when they run.
  const launchHelpers: ReturnType<typeof createLaunchHelpers> = createLaunchHelpers(() => ({ getMeta, projects, log, hcEngine: state.hcEngine, activeSessions, sessionWindows, getCachedSession }));
  const { withoutWindowLaunch, withForkProject, recordLaunchLink, endFailedStart, reattachSession } = launchHelpers;
  function launchedSessionError(sessionOptions: LaunchErrorOptions) {
    return launchHelpers.launchedSessionError(sessionOptions);
  }

  // The command guard's rules, for the Claude sessions another one asked for (app/open-terminal-launch.ts).
  const { launchedSessionSettings, guardAgain, guardRulesChanged } = createGuardRules(() => ({ path, getMeta, sessionMcpDir, effectiveSettings, launchedClaudeSettings, writeGuardRules, guardHooks, settingsArgument, followGuardRules, log }));
  return { launchHelpers, withoutWindowLaunch, withForkProject, recordLaunchLink, endFailedStart, reattachSession, launchedSessionError, launchedSessionSettings, guardAgain, guardRulesChanged };
}

function bootOpenTerminal(host: LaunchHost, helpers: ReturnType<typeof bootLaunchHelpers>) {
  const { withoutWindowLaunch, withForkProject, recordLaunchLink, endFailedStart, reattachSession, launchedSessionError, launchedSessionSettings, guardAgain } = helpers;
  const { getMeta, activeSessions, getCachedSession, log, activity, DEFAULT_HARNESS, getHarness, confirmFolderTrust, renewFolderTrust, effectiveShellProfileId, PROJECTS_DIR, state } = host;
  const { endTools, closeMcpServer, opencodeTools, cleanPtyEnv, shellEnvWrapperDir, spawnSessionPty, knowledge, CLIS_WITH_TOOLS, startMcpServer } = host;
  const { ipcMain, giveTools, claimKnownClaudeId, sessionWindows, startTerminalActivitySweep, wireSessionPty, claudeAccounts, accountWatch, otherClis } = host;
  // A session's launch, from a window, a phone, a schedule or another session
  // (app/open-terminal.ts). main.ts's state is read when a launch begins, and its
  // state again where a launch reads it after a wait.
  registerOpenTerminal(ipcMain, () => ({
    // The launch's own helpers (app/open-terminal-launch.ts).
    ...{ withoutWindowLaunch, reattachSession, withForkProject, launchedSessionError, launchedSessionSettings, guardAgain, endFailedStart, recordLaunchLink },
    // What main.ts holds.
    ...{ mainWindow: state.mainWindow, sessionsReady: state.sessionsReady, sessionControlReady: state.sessionControlReady, getMeta, activeSessions, getCachedSession, log, projects: activity.scheduling },
    ...{ DEFAULT_HARNESS, getHarness, confirmFolderTrust, renewFolderTrust, effectiveShellProfileId, PROJECTS_DIR, endTools, closeMcpServer, opencodeTools, cleanPtyEnv, shellEnvWrapperDir, spawnSessionPty, knowledge },
    ...{ CLIS_WITH_TOOLS, startMcpServer, giveTools, claimKnownClaudeId, sessionWindows, startTerminalActivitySweep, wireSessionPty, accounts: claudeAccounts, accountWatch, otherCli: otherClis.get },
    // The computer, its shells and the files of a session.
    ...{ fs, os, path, process, BrowserWindow, shouldBlockArchivedSession, shouldStartFresh, resolveShell, isWslShell, windowsToWslPath, encodeProjectPath, readHead, findOpenSession },
    ...{ shellArgs, quoteArgvForShell, envSourcePrefix, loopbackProxyPrefix, isTokenVar, bypassLoopbackProxy, withoutToken, createTerminalActivity, claudeAccountPrefix, claudeConversationPrefix },
    shellEnv: { ensureAccountFile: shellEnv.ensureAccountFile, terminalEnvLaunch: shellEnv.terminalEnvLaunch },
  }));
}

export function bootLaunch(host: LaunchHost) {
  const helpers = bootLaunchHelpers(host);
  bootOpenTerminal(host, helpers);
  return helpers;
}
