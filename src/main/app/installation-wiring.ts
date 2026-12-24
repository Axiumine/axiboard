// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the installation (installation/), put together from what main.ts has: the locators and the runners the app
// already uses for each program, the shell sessions start in, the access from the phone and the data folder. Making it
// runs nothing: a part is checked when the settings or a paired phone (remote-installation.ts) ask for it.
import os from 'node:os';
import type { Shell } from 'electron';
import { isObject } from '../../common/unknown-values';
import { getAuthMode } from '../codex-auth';
import { freeBytesOf } from '../disk-free';
import { findBinary } from '../find-binary';
import { glabHosts } from '../gitlab/hosts';
import { locateGlab, runGlab } from '../gitlab/glab';
import type { Agent } from '../installation/agents';
import type { Computer } from '../installation/commands';
import { registerInstallation } from '../installation/ipc';
import { installationParts, type PartsDeps } from '../installation/parts';
import { Installation } from '../installation/service';
import { readVersion } from '../installation/versions';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import { bundledGitMq } from '../merge-queue/git-mq-bundled';
import { INSTALL_COMMAND, locateGitMq } from '../merge-queue/git-mq-program';
import * as github from '../pull-requests';
import { runThroughShell } from '../shell-run';
import { isWslShell, resolveShell } from '../shell-profiles';
import { createClaudeFinder, createCodexFinder } from './factory-launch';
import { findOpenCode } from './factory-opencode';
import { locateHc } from './hc-adopt';
import '../remote-installation';

/** What of the CommonJS module cbm-locator is used here. */
interface CbmLocator {
  locateCbm: (options: { configured: string | null | undefined; exec: (file: string) => string }) => { version: string; ok: boolean } | null;
}
// eslint-disable-next-line @typescript-eslint/no-require-imports -- cbm-locator assigns module.exports, which an import cannot read
const cbmLocator = (): CbmLocator => require('../cbm-locator') as CbmLocator;

export interface InstallationWiringDeps {
  wrappers: Pick<Wrappers, 'guarded'>;
  shell: Pick<Shell, 'showItemInFolder'>;
  log: { warn(...args: unknown[]): void; transports: { file: { getFile(): { path: string } } } };
  getSetting: (key: string) => unknown;
  isCliEnabled: (cli: string) => boolean;
  /** The shell chosen for a folder, or for none in particular. */
  effectiveShellProfileId: (folder: null) => string;
  /** What a session's terminal gets of the app's environment. */
  cleanPtyEnv: Record<string, string | undefined>;
  dataDir: string;
  userDataDir: string;
  terminalEngine: () => { engine: string; reason?: string };
  phoneAccess: PartsDeps['phoneAccess'];
  /** The codebase-memory-mcp chosen in the settings, or null for the one that is found. */
  configuredCbm: () => string | null | undefined;
}

/** Where the folders programs are usually installed in have an agent's program. */
function agentFinder(env: NodeJS.ProcessEnv, home: string): (cli: Agent) => string | null {
  const io = { findBinary, env, home };
  const finders = { claude: createClaudeFinder(io), codex: createCodexFinder(io), opencode: () => findOpenCode(io) };
  return cli => finders[cli]();
}

function sessionShell({ effectiveShellProfileId }: InstallationWiringDeps): ReturnType<PartsDeps['shell']> {
  const profile = resolveShell(effectiveShellProfileId(null));
  return { ...profile, isWsl: isWslShell(profile.path) };
}

function engineOf({ getSetting, terminalEngine }: InstallationWiringDeps): ReturnType<PartsDeps['engine']> {
  const global = getSetting('global');
  const { engine, reason } = terminalEngine();
  return {
    isWanted: !isObject(global) || global.terminalEngine !== 'inside',
    isRunning: engine === 'hc',
    hasFailed: reason?.includes('could not start') ?? false,
  };
}

function gitMqProgram(): ReturnType<PartsDeps['locateGitMq']> {
  const file = locateGitMq();
  return file === null ? null : { path: file, isBundled: file === bundledGitMq(process.env) };
}

export function partsDeps(deps: InstallationWiringDeps): PartsDeps {
  const computer: Computer = { platform: process.platform, arch: process.arch, home: os.homedir() };
  return {
    computer, dataDir: deps.dataDir, freeBytesOf, phoneAccess: deps.phoneAccess,
    shell: () => sessionShell(deps), run: runThroughShell, env: deps.cleanPtyEnv, isCliEnabled: deps.isCliEnabled,
    find: agentFinder(process.env, computer.home), codexAuthMode: getAuthMode,
    locateGh: () => github.locateGh(), runGh: (args, options) => github.run(args, options),
    locateGlab: () => locateGlab(), runGlab, glabHosts: () => glabHosts({ fresh: true }),
    read: readVersion, locateCbm: exec => cbmLocator().locateCbm({ configured: deps.configuredCbm(), exec }), locateHc: exec => locateHc({ userDataDir: deps.userDataDir, exec }), engine: () => engineOf(deps),
    locateGitMq: gitMqProgram, gitMqInstall: INSTALL_COMMAND,
  };
}

export function createInstallation(ipcMain: IpcMainLike, deps: InstallationWiringDeps): void {
  const { wrappers, shell, log } = deps;
  const installation = new Installation({ parts: installationParts(partsDeps(deps)), log });
  registerInstallation(ipcMain, wrappers, { installation, showLog: () => { shell.showItemInFolder(log.transports.file.getFile().path); } });
}
