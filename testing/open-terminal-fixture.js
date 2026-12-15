// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The launch handler of src/main/app/open-terminal.ts over stand-ins for everything it depends on, for the coverage
// tests of test/open-terminal.coverage-*.test.js.
'use strict';
const srcPaths = require('./paths');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const shells = require(srcPaths.file('src/main/shell-profiles.ts'));
const { register } = require(srcPaths.file('src/main/app/open-terminal.ts'));

const nothing = () => {};

/** The launch handler with every dependency a stand-in; `over` replaces any of them. */
function fixture(over = {}) {
  const calls = { spawn: null, launchInput: null, logs: { info: [], warn: [], error: [] }, trust: [], bypass: [], link: [], schedule: [] };
  const sessions = new Map();
  const accounts = {
    has: (id) => id === 'acc', configDir: (id) => (id === 'acc' ? '/acc/dir' : null), configFile: (id) => `/cfg/${id}.json`,
    folderKey: (id, encoded) => encoded, idOfFolder: () => 'acc', lastUsedIn: () => null, fallback: () => 'default', ...over.accounts,
  };
  const harness = {
    id: 'claude', label: 'Claude', binary: 'claude',
    buildLaunchArgs: (input) => { calls.launchInput = input; return []; }, ...over.harness,
  };
  let handler;
  const deps = {
    ...shells, fs, os, path, process: { platform: 'linux' }, accounts, accountWatch: { watch: nothing },
    withoutWindowLaunch: (event, options) => options, withForkProject: (options) => options, mainWindow: { main: true },
    sessionsReady: null, sessionControlReady: null, reattachSession: nothing, shouldBlockArchivedSession: () => false,
    shouldStartFresh: ({ isNew, hasCachedSession }) => isNew || !hasCachedSession, findOpenSession: () => null,
    getMeta: () => null, getCachedSession: () => null, activeSessions: sessions,
    projects: {
      launchContext: () => null, mergeAddDirs: (current, add) => [current, ...add].filter(Boolean).join(','), envFilesFor: async () => [],
      claudeAccountOf: () => null, recordLaunchAssignment: () => null, recordPlanLink: (...args) => calls.link.push(args),
      recordScheduleRun: (...args) => calls.schedule.push(args), ...over.projects,
    },
    DEFAULT_HARNESS: 'claude', getHarness: () => harness, BrowserWindow: { fromWebContents: () => null },
    confirmFolderTrust: async (win, dirs) => { calls.trust.push([win, dirs]); },
    effectiveShellProfileId: () => 'bash', encodeProjectPath: (p) => p.replace(/[\\/]/g, '-'), readHead: () => '',
    PROJECTS_DIR: path.join(os.tmpdir(), 'axiboard-no-projects'), endTools: nothing, closeMcpServer: nothing,
    cleanPtyEnv: { PATH: '/usr/bin:/bin' }, shellEnv: { ensureAccountFile: () => '/wrap/account.sh', terminalEnvLaunch: (shell, files, o) => ({ args: o.args, env: o.env, files }) },
    shellEnvWrapperDir: () => '/wrap', CLIS_WITH_TOOLS: new Set(), launchedSessionError: () => null, giveTools: () => null,
    launchedSessionSettings: () => null, isTokenVar: () => false, withoutToken: (text) => String(text), bypassLoopbackProxy: (env, address) => calls.bypass.push([env, address]),
    createTerminalActivity: () => null, startTerminalActivitySweep: nothing, claimKnownClaudeId: nothing,
    sessionWindows: { takeOwnership: nothing }, wireSessionPty: nothing, recordLaunchLink: nothing, endFailedStart: nothing,
    knowledge: { sessionLaunch: () => ({}) }, startMcpServer: async () => null,
    opencodeTools: { checkChoice: async () => null, plan: () => ({}), command: () => '', started: () => null, discard: nothing },
    log: { info: (...a) => calls.logs.info.push(a.join(' ')), warn: (...a) => calls.logs.warn.push(a.join(' ')), error: (...a) => calls.logs.error.push(a.map(String).join(' ')) },
    spawnSessionPty: (...spawned) => {
      const [file, args, options, labels, token] = spawned;
      calls.spawn = { file, args, options, labels, token };
      return { pid: 1 };
    },
    ...over.deps,
  };
  register({ handle: (channel, fn) => { handler = fn; } }, () => deps);
  /** `where`: the `event` of the window that asks (none: a remote call) and the `projectPath` it starts in. */
  const launch = (id, isNew, options = {}, where = {}) => (
    handler(where.event ?? null, id, where.projectPath ?? os.tmpdir(), isNew, options)
  );
  return { launch, calls, sessions, deps, accounts, harness };
}

module.exports = { fixture };
