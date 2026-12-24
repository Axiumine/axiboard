// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The programs Axiboard itself runs, in the check of the installation: codebase-memory-mcp (the code graph), herdr-core
// (the terminals that outlive the app) and git-mq (the merge queue). Each is looked for by the locator the app uses.
import type { InstallationFinding } from '../../../shared/src/installation';
import type { HcLocation } from '../app/hc-adopt';
import type { Computer } from './commands';
import { withInstall } from './commands';
import type { PartCheck } from './service';
import { LATE, locateAside, versionIn, type ReadVersion, type Said } from './versions';

type Exec = (file: string) => string;

export interface ProgramDeps {
  computer: Computer;
  read: ReadVersion;
  /** locateCbm: `ok` is false for one older than the app needs. */
  locateCbm: (exec: Exec) => { version: string; ok: boolean } | null;
  locateHc: (exec: Exec) => Pick<HcLocation, 'version' | 'source'> | null;
  /** Where sessions run: herdr-core is wanted in the settings, and they are in it now, or it failed to start. */
  engine: () => { isWanted: boolean; isRunning: boolean; hasFailed: boolean };
  locateGitMq: () => string | null;
  /** The one that comes with the app; null when there is none. */
  bundledGitMq: () => string | null;
  gitMqInstall: string;
}

const isAnyLate = (said: readonly Said[]): boolean => said.some(({ isLate }) => isLate);

const DOES_NOT_START = 'It is on this computer, but it does not start. Installing it again may repair it.';

async function checkCbm({ computer, read, locateCbm }: ProgramDeps): Promise<InstallationFinding> {
  const { found, said } = await locateAside(locateCbm, read);
  if (found?.ok) return { state: 'ok', version: found.version, source: 'installed', text: 'The Node Knowledge tab and your agents read the code graph with it.' };
  // Its own `update` only prints the installer's command, or ran it in the older ones: the installer is the update.
  if (found) return withInstall({ state: 'fix', version: found.version, source: 'installed', text: 'Too old for the Node Knowledge tab. Installing it again updates it, and writes its entry in your agents\' settings.' }, 'cbm', computer);
  if (isAnyLate(said)) return LATE;
  if (said.length > 0) return withInstall({ state: 'fix', source: 'installed', text: DOES_NOT_START }, 'cbm', computer);
  return withInstall({ state: 'optional', text: 'Not installed. The Node Knowledge tab needs it, and can download it for you.' }, 'cbm', computer);
}

const ENDS_WITH_APP = 'sessions run inside Axiboard and end when it quits';

const RUNNING: InstallationFinding = { state: 'ok', text: 'Sessions keep running when Axiboard quits.' };

/** herdr-core is there: whether the sessions are in it. */
function engineState({ version, source }: Pick<HcLocation, 'version' | 'source'>, { isRunning, hasFailed }: ReturnType<ProgramDeps['engine']>): InstallationFinding {
  const copy = { version, source: source === 'bundled' ? 'app' : 'installed' } as const;
  if (isRunning) return { ...RUNNING, ...copy };
  if (hasFailed) return { state: 'fix', ...copy, text: `It did not start, so ${ENDS_WITH_APP}. The log says why.` };
  return { state: 'fix', ...copy, text: `Not in use yet, so ${ENDS_WITH_APP}. Restart Axiboard to use it.` };
}

async function checkHc({ computer, read, locateHc, engine }: ProgramDeps): Promise<InstallationFinding> {
  if (computer.platform === 'win32' && computer.arch === 'arm64') return { state: 'unavailable', text: `There is none for Windows on Arm: ${ENDS_WITH_APP}.` };
  const now = engine();
  if (!now.isWanted) return { state: 'optional', text: `Turned off under Terminal Engine: ${ENDS_WITH_APP}.` };
  const { found, said } = await locateAside(locateHc, read);
  if (found) return engineState(found, now);
  if (now.isRunning) return RUNNING;
  if (isAnyLate(said)) return LATE;
  const isOld = said.some(({ text }) => versionIn(text) !== undefined);
  if (said.length > 0) return withInstall({ state: 'fix', source: 'installed', text: isOld ? `Too old, so ${ENDS_WITH_APP}.` : DOES_NOT_START }, 'hc', computer);
  return withInstall({ state: 'fix', text: `Not found, so ${ENDS_WITH_APP}.` }, 'hc', computer);
}

async function checkGitMq({ computer, read, locateGitMq, bundledGitMq, gitMqInstall }: ProgramDeps): Promise<InstallationFinding> {
  if (computer.platform === 'win32') return { state: 'unavailable', text: 'The merge queue works on macOS and Linux only.' };
  const program = locateGitMq();
  if (program === null) return { state: 'optional', text: 'Not installed. The merge queue needs it. Installing it takes Rust (cargo).', command: gitMqInstall };
  const source = program === bundledGitMq() ? 'app' : 'installed';
  const said = await read(program);
  if (said.isLate) return { ...LATE, source };
  const version = versionIn(said.text);
  // The app runs its own copy before any other: installing one would change nothing.
  if (version === undefined && source === 'app') return { state: 'fix', source, text: 'The copy that comes with Axiboard does not start. Installing Axiboard again may repair it.' };
  if (version === undefined) return { state: 'fix', source, text: DOES_NOT_START, command: gitMqInstall };
  return { state: 'ok', version, source, text: 'The merge queue can run.' };
}

export const programParts = (deps: ProgramDeps): PartCheck[] => [
  { id: 'cbm', label: 'Code graph (codebase-memory-mcp)', check: () => checkCbm(deps) },
  { id: 'herdr-core', label: 'Terminals (herdr-core)', check: () => checkHc(deps) },
  { id: 'git-mq', label: 'Merge queue (git-mq)', check: () => checkGitMq(deps) },
];
