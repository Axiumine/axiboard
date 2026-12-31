// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents' programs in the check of the installation: Claude Code, Codex and OpenCode. Each is only asked its version,
// from the user's login shell and by the name a session calls it with (terminals/open-terminal.ts): an alias, a function and
// the PATH of that shell count, as they do for a session. One that is turned off under CLI Agents is not run at all. What
// cannot be told from here is said so, and is not called a problem.
import path from 'node:path';
import { versionAtLeast } from '../../../shared/src/command-catalog-model';
import type { InstallationFinding } from '../../../shared/src/installation';
import type { ShellResult, ShellRun } from '../shell-run';
import type { Computer, Installable } from './commands';
import { installCommand, pathCommand, withCommand, withInstall } from './commands';
import type { PartCheck } from './service';
import { LATE, versionIn } from './versions';

export interface AgentDeps {
  computer: Computer;
  exists: (file: string) => boolean;
  /** The shell sessions start in; `isWsl` when it is inside Windows' Linux, where nothing can be run out of sight. */
  shell: () => { path: string; args?: readonly string[]; isWsl: boolean };
  run: (spec: ShellRun) => Promise<ShellResult>;
  env: NodeJS.ProcessEnv;
  isCliEnabled: (cli: string) => boolean;
  /** Where the folders programs are usually installed in have this one; null when none does. */
  find: (cli: Agent) => string | null;
  /** How Codex is signed in, from its own file; null when the file does not say: it has other ways. */
  codexAuthMode: () => 'chatgpt' | 'apikey' | null;
}

export type Agent = Extract<Installable, 'claude' | 'codex' | 'opencode'>;

const LIMIT_MS = 10_000;
const NAMES: Readonly<Record<Agent, string>> = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };
const OR_TURN_IT_OFF = 'or turn it off under CLI Agents if you do not use it';

/** What a shell answers for a program it does not find. */
const NOT_FOUND = 127;

/** Whether the shell has that answer: PowerShell, cmd and nushell end the same way whatever went wrong. */
function tellsNotFound(shell: string): boolean {
  const name = path.win32.basename(shell).toLowerCase();
  return name.includes('sh') && !/powershell|pwsh/.test(name);
}

/** Why the shell did not start it, as far as its answer tells. */
function notStarted(cli: Agent, code: number, shell: string, { computer, exists, find }: AgentDeps): InstallationFinding {
  const problem = (text: string): InstallationFinding => withInstall({ state: 'fix', text }, cli, computer);
  const file = find(cli);
  if (!tellsNotFound(shell)) {
    return problem(file === null ? `Your shell did not start it. Install it, ${OR_TURN_IT_OFF}.` : 'It is on this computer, but your shell did not start it. Installing it again may repair it.');
  }
  if (code !== NOT_FOUND) return problem('Your shell finds it, but it does not start. Installing it again may repair it.');
  if (file === null) return problem(`Not found. Install it, ${OR_TURN_IT_OFF}.`);
  const elsewhere = { state: 'fix', text: 'It is on this computer, but your shell does not find it, so a session cannot start it.' } as const;
  return withCommand(elsewhere, pathCommand(path.dirname(file), shell, computer, exists) ?? installCommand(cli, computer));
}

const STARTS = 'Sessions can start with it.';

/** What a version that works is worth to Axiboard. */
function started(cli: Agent, version: string, { computer, codexAuthMode }: AgentDeps): InstallationFinding {
  if (cli === 'codex' && codexAuthMode() === null) return { state: 'ok', version, text: `${STARTS} Whether it is signed in cannot be seen from here.` };
  if (cli !== 'opencode' || versionAtLeast(version, '2.4.1')) return { state: 'ok', version, text: STARTS };
  if (versionAtLeast(version, '2.0.0')) return { state: 'ok', version, text: `${STARTS} Axiboard's tools for sessions need 2.4.1 or newer.` };
  return withInstall({ state: 'fix', version, text: 'Axiboard reads the sessions of OpenCode 2 only. Installing it again brings the newest.' }, cli, computer);
}

/** What running it takes: the shell sessions start in, and where. */
type VersionDeps = Pick<AgentDeps, 'run' | 'env' | 'computer'>;

function askVersion(cli: Agent, { run, env, computer }: VersionDeps, { path: shell, args = [] }: Pick<ReturnType<AgentDeps['shell']>, 'path' | 'args'>): Promise<ShellResult> {
  return run({ cli, binary: cli, args: ['--version'], typed: `${cli} --version`, cwd: computer.home, env, timeoutMs: LIMIT_MS, launch: { shell, extraArgs: [...args] } });
}

/** Whether a session could start it: `broken` when the shell has it and it does not start, `unknown` when that cannot be told. */
export type AgentPresence = 'found' | 'missing' | 'broken' | 'unknown';

/** The shell is only asked when the program is in none of the usual folders, so that a usual start waits for nothing. */
export async function agentPresence(cli: Agent, deps: VersionDeps & Pick<AgentDeps, 'shell' | 'find'>): Promise<AgentPresence> {
  if (deps.find(cli) !== null) return 'found';
  const shell = deps.shell();
  if (shell.isWsl) return 'unknown';
  const { code, timedOut } = await askVersion(cli, deps, shell);
  if (timedOut || code < 0) return 'unknown';
  if (code === 0) return 'found';
  return !tellsNotFound(shell.path) || code === NOT_FOUND ? 'missing' : 'broken';
}

async function checkAgent(cli: Agent, deps: AgentDeps): Promise<InstallationFinding> {
  if (!deps.isCliEnabled(cli)) return { state: 'optional', text: 'Turned off under CLI Agents.' };
  const chosen = deps.shell();
  if (chosen.isWsl) return { state: 'unknown', text: 'Sessions start inside WSL, where it cannot be checked from here.' };
  const { path: shell } = chosen;
  const { code, stdout, timedOut } = await askVersion(cli, deps, chosen);
  if (timedOut) return LATE;
  if (code < 0) return { state: 'unknown', text: 'Your shell stopped before it said a version.' };
  if (code !== 0) return notStarted(cli, code, shell, deps);
  const version = versionIn(stdout);
  return version === undefined ? { state: 'unknown', text: 'It starts, but it did not say its version.' } : started(cli, version, deps);
}

export const agentParts = (deps: AgentDeps): PartCheck[] => (['claude', 'codex', 'opencode'] as const).map((cli) => ({ id: cli, label: NAMES[cli], check: () => checkAgent(cli, deps) }));
