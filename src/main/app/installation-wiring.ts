// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the installation (installation/), put together from what main.ts has: the locators and the runners the app
// already uses for each program, the shell sessions start in, the access from the phone and the data folder. Making it
// runs nothing: a part is checked when the settings or a paired phone (remote-installation.ts) ask for it.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { promisify } from 'node:util';
import type { Shell } from 'electron';
import { fieldsOf, isObject } from '../../common/unknown-values';
import { voiceChoices } from '../../common/voice-choices';
import { getAuthMode } from '../codex-auth';
import { runsInServer } from '../data-lock';
import { freeBytesOf } from '../disk-free';
import { findBinary } from '../find-binary';
import { readHosts } from '../gitlab/hosts';
import { locateGlab, runGlab } from '../gitlab/glab';
import type { Agent } from '../installation/agents';
import type { Computer } from '../installation/commands';
import { registerInstallation } from '../installation/ipc';
import { installationParts, type PartsDeps } from '../installation/parts';
import { screenAppBeside } from '../installation/screen';
import { Installation } from '../installation/service';
import { readVersion } from '../installation/versions';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { AccessDeps } from '../listening/access';
import { Ollama } from '../local-model/ollama';
import { bundledGitMq } from '../merge-queue/git-mq-bundled';
import { INSTALL_COMMAND, locateGitMq } from '../merge-queue/git-mq-program';
import * as github from '../pull-requests';
import { foundProgram } from '../screen/mac-program';
import { runThroughShell } from '../shell-run';
import { isWslShell, resolveShell } from '../shell-profiles';
import { speechLibraryFile } from '../speech/library-file';
import type { Speech } from '../speech/service';
import { createClaudeFinder, createCodexFinder } from './factory-launch';
import { isActingOn, type Here } from '../hands/tried';
import { findOpenCode } from './factory-opencode';
import { locateHc } from './hc-adopt';
import { offerLog } from '../remote-installation';

/** What of the CommonJS module cbm-locator is used here. */
interface CbmLocator {
  locateCbm: (options: { configured: string | null | undefined; exec: (file: string) => string }) => { version: string; ok: boolean } | null;
}
// eslint-disable-next-line @typescript-eslint/no-require-imports -- cbm-locator assigns module.exports, which an import cannot read
const cbmLocator = (): CbmLocator => require('../cbm-locator') as CbmLocator;

export interface InstallationWiringDeps {
  wrappers: Pick<Wrappers, 'guardedEvent'>;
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
  speech: Pick<Speech, 'atRest'>;
  systemPreferences: Pick<AccessDeps['systemPreferences'], 'getMediaAccessStatus'>;
  /** Runs a program of the system; Node does when it is left out. */
  runProgram?: (file: string, args: string[], options: { timeout: number }) => Promise<unknown>;
  /** The computer and the program that runs; those of this process when it is left out. */
  here?: Here;
}

/** Where the folders programs are usually installed in have an agent's program. */
function agentFinder(env: NodeJS.ProcessEnv, home: string): (cli: Agent) => string | null {
  const io = { findBinary, env, home };
  const finders = { claude: createClaudeFinder(io), codex: createCodexFinder(io), opencode: () => findOpenCode(io) };
  return (cli) => finders[cli]();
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

const SIGNATURE_LIMIT_MS = 15_000;

/** The voice and the screen: nothing of them is started. */
function voiceAndScreen({ getSetting, dataDir, speech, systemPreferences, runProgram = promisify(execFile), here }: InstallationWiringDeps): Pick<PartsDeps, 'hasSpeechLibrary' | 'speechAtRest' | 'freeSpeechBytes' | 'choices' | 'microphoneAccess' | 'ollama' | 'screen'> {
  const saved = () => fieldsOf(getSetting('global'));
  const library = speechLibraryFile(process, (name) => require.resolve(name));
  const screenApp = screenAppBeside(process.execPath);
  return {
    hasSpeechLibrary: () => library !== null && fs.existsSync(library),
    speechAtRest: () => speech.atRest(),
    freeSpeechBytes: () => freeBytesOf(dataDir),
    choices: () => {
      const { engine, isAlwaysListening, model } = voiceChoices(saved());
      return { engine, isAlwaysListening, model, isModelChosen: saved().voiceModel !== undefined };
    },
    microphoneAccess: () => systemPreferences.getMediaAccessStatus('microphone'),
    ollama: new Ollama({ address: () => process.env.OLLAMA_HOST }),
    screen: {
      turnedOn: () => ({ looks: saved().agentsSeeScreen === true, acts: isActingOn(saved(), here) }),
      isThere: () => fs.existsSync(screenApp),
      isForThisMac: () => foundProgram() !== null,
      isWhole: () =>
        runProgram('/usr/bin/codesign', ['--verify', '--strict', screenApp], { timeout: SIGNATURE_LIMIT_MS }).then(
          () => true,
          () => false,
        ),
    },
  };
}

export function partsDeps(deps: InstallationWiringDeps): PartsDeps {
  const computer: Computer = { platform: process.platform, arch: process.arch, home: os.homedir() };
  return {
    ...voiceAndScreen(deps),
    isServer: runsInServer(),
    computer,
    exists: (file) => fs.existsSync(file),
    dataDir: deps.dataDir,
    freeBytesOf,
    phoneAccess: deps.phoneAccess,
    shell: () => sessionShell(deps),
    run: runThroughShell,
    env: deps.cleanPtyEnv,
    isCliEnabled: deps.isCliEnabled,
    find: agentFinder(process.env, computer.home),
    codexAuthMode: getAuthMode,
    locateGh: () => github.locateGh(),
    runGh: (args, options) => github.run(args, options),
    locateGlab: () => locateGlab(),
    runGlab,
    glabHosts: readHosts,
    read: readVersion,
    locateCbm: (exec) => cbmLocator().locateCbm({ configured: deps.configuredCbm(), exec }),
    locateHc: (exec) => locateHc({ userDataDir: deps.userDataDir, exec }),
    engine: () => engineOf(deps),
    locateGitMq: () => locateGitMq(),
    bundledGitMq: () => bundledGitMq(process.env),
    gitMqInstall: INSTALL_COMMAND,
  };
}

export function createInstallation(ipcMain: IpcMainLike, deps: InstallationWiringDeps): void {
  const { wrappers, shell, log } = deps;
  const installation = new Installation({ parts: installationParts(partsDeps(deps)), log });
  offerLog(() => log.transports.file.getFile().path);
  registerInstallation(ipcMain, wrappers, {
    installation,
    showLog: () => {
      shell.showItemInFolder(log.transports.file.getFile().path);
    },
  });
}
