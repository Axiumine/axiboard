// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents' programs in the check of the installation: Claude Code, Codex and OpenCode. Each is only asked its version,
// from the user's login shell as a session is started: what that shell finds is what a session gets, whatever else is on
// the computer. One that is turned off under CLI Agents is not run at all.
import path from 'node:path';
import type { InstallationFinding } from '../../../shared/src/installation';
import type { ShellResult, ShellRun } from '../shell-run';
import type { Computer, Installable } from './commands';
import { installCommand, pathCommand, withCommand } from './commands';
import type { PartCheck } from './service';
import { versionIn } from './versions';

export interface AgentDeps {
  computer: Computer;
  /** The shell sessions start in; `isWsl` when it is inside Windows' Linux, where nothing can be run out of sight. */
  shell: () => { path: string; args?: readonly string[]; isWsl: boolean };
  run: (spec: ShellRun) => Promise<ShellResult>;
  env: NodeJS.ProcessEnv;
  isCliEnabled: (cli: string) => boolean;
  /** Where the folders programs are usually installed in have this one; null when none does. */
  find: (cli: Agent) => string | null;
  /** How Codex is signed in, from its own file. */
  codexAuthMode: () => 'chatgpt' | 'apikey' | null;
}

export type Agent = Extract<Installable, 'claude' | 'codex' | 'opencode'>;

const LIMIT_MS = 10_000;
const NAMES: Readonly<Record<Agent, string>> = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };
const OR_TURN_IT_OFF = 'or turn it off under CLI Agents if you do not use it';

/** What a shell answers for a program it does not find. */
const NOT_FOUND = 127;

/** Why the shell did not start it: it is not there, it is in a folder the shell does not look in, or it fails. */
function notStarted(cli: Agent, code: number, shell: string, { computer, find }: AgentDeps): InstallationFinding {
  const file = find(cli);
  // Windows' shells have no code of their own for it.
  const isNotFound = code === NOT_FOUND || computer.platform === 'win32';
  const install = installCommand(cli, computer);
  if (file === null && isNotFound) return withCommand({ state: 'fix', text: `Not installed. Install it, ${OR_TURN_IT_OFF}.` }, install);
  if (file !== null && code === NOT_FOUND) {
    const text = 'It is on this computer, but in a folder your shell does not look in, so a session cannot start it.';
    return withCommand({ state: 'fix', text }, pathCommand(path.dirname(file), shell, computer) ?? install);
  }
  return withCommand({ state: 'fix', text: 'It is on this computer, but it does not start. Installing it again may repair it.' }, install);
}

async function checkAgent(cli: Agent, deps: AgentDeps): Promise<InstallationFinding> {
  if (!deps.isCliEnabled(cli)) return { state: 'optional', text: 'Turned off under CLI Agents.' };
  const { path: shell, args = [], isWsl } = deps.shell();
  if (isWsl) return { state: 'unavailable', text: 'Sessions start inside WSL, where it cannot be checked from here.' };
  const answer = await deps.run({
    cli, binary: cli, args: ['--version'], cwd: deps.computer.home, env: deps.env, timeoutMs: LIMIT_MS, launch: { shell, extraArgs: [...args] },
  });
  if (answer.timedOut) return { state: 'fix', text: 'It did not say its version within 10 seconds. The computer may be busy: check again.' };
  const version = answer.code === 0 ? versionIn(answer.stdout) : undefined;
  if (version === undefined) return notStarted(cli, answer.code, shell, deps);
  if (cli === 'codex' && deps.codexAuthMode() === null) return { state: 'fix', version, text: 'Not signed in.', command: 'codex login' };
  return { state: 'ok', version, text: 'Sessions can start with it.' };
}

export const agentParts = (deps: AgentDeps): PartCheck[] =>
  (['claude', 'codex', 'opencode'] as const).map(cli => ({ id: cli, label: NAMES[cli], check: () => checkAgent(cli, deps) }));
