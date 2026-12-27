// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The launch handler of src/main/app/open-terminal.ts over stand-ins for everything it depends on, for the coverage
// tests of test/open-terminal.coverage-*.test.js.
'use strict';
const srcPaths = require('./paths');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
/** @type {typeof import('../src/main/shell-profiles')} */
const shells = require(srcPaths.file('src/main/shell-profiles.ts'));

/** @typedef {import('./vm').Fn} Fn */
/** @typedef {{ register(ipcMain: { handle(channel: string, listener: Fn): void }, get: () => object): void }} LaunchModule */
/** @type {LaunchModule} */
const { register } = require(srcPaths.file('src/main/app/open-terminal.ts'));

/** @typedef {Record<'accounts' | 'harness' | 'projects' | 'deps', Record<string, unknown>>} Over */
/** @typedef {{ file: unknown, args: unknown, options: unknown, labels: unknown, token: unknown }} Spawned */
/**
 * What the handler asked of its dependencies.
 * @typedef {object} Calls
 * @property {Spawned | null} spawn
 * @property {unknown} launchInput
 * @property {Record<'info' | 'warn' | 'error', string[]>} logs
 * @property {unknown[][]} trust
 * @property {unknown[][]} bypass
 * @property {unknown[][]} link
 * @property {unknown[][]} schedule
 */

const nothing = () => {};

/** The launch handler with every dependency a stand-in; `over` replaces any of them. */
function fixture(/** @type {Partial<Over>} */ over = {}) {
  /** @type {Calls} */
  const calls = { spawn: null, launchInput: null, logs: { info: [], warn: [], error: [] }, trust: [], renewed: [], bypass: [], link: [], schedule: [] };
  /** @type {Map<string, unknown>} */
  const sessions = new Map();
  const accounts = {
    has: (/** @type {string} */ id) => id === 'acc',
    configDir: (/** @type {string} */ id) => (id === 'acc' ? '/acc/dir' : null),
    configFile: (/** @type {string} */ id) => `/cfg/${id}.json`,
    folderKey: (/** @type {string} */ id, /** @type {string} */ encoded) => encoded,
    idOfFolder: () => 'acc',
    lastUsedIn: () => null,
    fallback: () => 'default',
    ...over.accounts,
  };
  const harness = {
    id: 'claude',
    label: 'Claude',
    binary: 'claude',
    buildLaunchArgs: (/** @type {unknown} */ input) => {
      calls.launchInput = input;
      return [];
    },
    ...over.harness,
  };
  /** @type {Set<string>} */
  const withTools = new Set();
  /** @type {Fn | undefined} */
  let handler;
  const deps = {
    ...shells,
    fs,
    os,
    path,
    process: { platform: 'linux' },
    accounts,
    accountWatch: { watch: nothing },
    withoutWindowLaunch: (/** @type {unknown} */ event, /** @type {unknown} */ options) => options,
    withForkProject: (/** @type {unknown} */ options) => options,
    mainWindow: { main: true },
    sessionsReady: null,
    sessionControlReady: null,
    reattachSession: nothing,
    shouldBlockArchivedSession: () => false,
    shouldStartFresh: (/** @type {{ isNew: boolean, hasCachedSession: boolean }} */ { isNew, hasCachedSession }) => isNew || !hasCachedSession,
    findOpenSession: () => null,
    getMeta: () => null,
    getCachedSession: () => null,
    activeSessions: sessions,
    projects: {
      launchContext: () => null,
      mergeAddDirs: (/** @type {unknown} */ current, /** @type {unknown[]} */ add) => [current, ...add].filter(Boolean).join(','),
      envFilesFor: async () => [],
      claudeAccountOf: () => null,
      recordLaunchAssignment: () => null,
      recordPlanLink: (/** @type {unknown[]} */ ...args) => calls.link.push(args),
      recordScheduleRun: (/** @type {unknown[]} */ ...args) => calls.schedule.push(args),
      ...over.projects,
    },
    DEFAULT_HARNESS: 'claude',
    getHarness: () => harness,
    BrowserWindow: { fromWebContents: () => null },
    confirmFolderTrust: async (/** @type {unknown} */ win, /** @type {unknown} */ dirs) => {
      calls.trust.push([win, dirs]);
    },
    renewFolderTrust: async (/** @type {unknown} */ projectId) => {
      calls.renewed.push(projectId);
    },
    effectiveShellProfileId: () => 'bash',
    encodeProjectPath: (/** @type {string} */ p) => p.replace(/[\\/]/g, '-'),
    readHead: () => '',
    PROJECTS_DIR: path.join(os.tmpdir(), 'axiboard-no-projects'),
    endTools: nothing,
    closeMcpServer: nothing,
    cleanPtyEnv: { PATH: '/usr/bin:/bin' },
    shellEnv: { ensureAccountFile: () => '/wrap/account.sh', terminalEnvLaunch: (/** @type {string} */ shell, /** @type {string[]} */ files, /** @type {{ args: string[], env: Record<string, string | undefined> }} */ o) => ({ args: o.args, env: o.env, files }) },
    shellEnvWrapperDir: () => '/wrap',
    CLIS_WITH_TOOLS: withTools,
    launchedSessionError: () => null,
    giveTools: () => null,
    launchedSessionSettings: () => null,
    guardAgain: () => '',
    isTokenVar: () => false,
    withoutToken: (/** @type {unknown} */ text) => String(text),
    bypassLoopbackProxy: (/** @type {unknown} */ env, /** @type {unknown} */ address) => calls.bypass.push([env, address]),
    createTerminalActivity: () => null,
    startTerminalActivitySweep: nothing,
    claimKnownClaudeId: nothing,
    sessionWindows: { takeOwnership: nothing },
    wireSessionPty: nothing,
    recordLaunchLink: nothing,
    endFailedStart: nothing,
    knowledge: { sessionLaunch: () => ({}) },
    startMcpServer: async () => null,
    opencodeTools: { checkChoice: async () => null, plan: () => ({}), command: () => '', started: () => null, discard: nothing },
    log: { info: (/** @type {unknown[]} */ ...a) => calls.logs.info.push(a.join(' ')), warn: (/** @type {unknown[]} */ ...a) => calls.logs.warn.push(a.join(' ')), error: (/** @type {unknown[]} */ ...a) => calls.logs.error.push(a.map(String).join(' ')) },
    spawnSessionPty: (/** @type {unknown[]} */ ...spawned) => {
      const [file, args, options, labels, token] = spawned;
      calls.spawn = { file, args, options, labels, token };
      return { pid: 1 };
    },
    ...over.deps,
  };
  register(
    {
      handle: (channel, fn) => {
        handler = fn;
      },
    },
    () => deps,
  );
  /** `where`: the `event` of the window that asks (none: a remote call) and the `projectPath` it starts in. */
  const launch = (/** @type {string} */ id, /** @type {boolean} */ isNew, options = {}, /** @type {{ event?: unknown, projectPath?: string }} */ where = {}) => {
    if (!handler) throw new TypeError('the module registered no handler');
    return handler(where.event ?? null, id, where.projectPath ?? os.tmpdir(), isNew, options);
  };
  return { launch, calls, sessions, deps, accounts, harness };
}

module.exports = { fixture };
