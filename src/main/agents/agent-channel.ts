// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the text of an agent reaches Codex and OpenCode. As instructions when the CLI can take them from here: Codex's
// developer_instructions, an entry of the OpenCode session's own instructions. Else as a line of the first message that
// names the file with the text. Claude Code has its own channel (harnesses/claude-launch.ts).

import type { AgentCli } from '../../../shared/src/agent-profile';
import type { Launch, Options } from '../app/open-terminal-types';
import { canUseScript } from '../opencode-launch';
import { isPosixShell, quoteArgForShell } from '../shell-profiles';
import type { AgentStart } from './agent-launch-types';
import { codexHomeOf, mergedInstructions, userInstructions, type ConfigIo } from './codex-instructions';

export type AgentChannel = 'instructions' | 'message';

/** OpenCode's own limit for an entry, in bytes of its JSON. */
const OPENCODE_MAX_BYTES = 262_144;
/** Linux takes 131,072 bytes in one argument, and the whole command is one argument of the shell. */
const CODEX_MAX_BYTES = 120_000;

/** On Windows codex.cmd goes through cmd.exe, whatever the shell is, and other shells quote in other ways. */
const codexTakesText = (shell: string, platform: string, customArgs: string): boolean => platform !== 'win32' && isPosixShell(shell) && !customArgs.includes('developer_instructions');

/**
 * How the agent's text reaches a session: `message` is the fallback, which the user is told of. `born` says whether the
 * conversation began with this agent. Codex may still take the fallback at the start, when a file of its configuration
 * cannot be read or the command would be too long.
 */
export function agentChannel(cli: AgentCli, shell: string, born: boolean, { customArgs = '', platform = process.platform }: { customArgs?: string; platform?: string } = {}): AgentChannel {
  if (cli === 'claude') return 'instructions';
  if (cli === 'opencode') return canUseScript({ shell, platform, customArgs }) ? 'instructions' : 'message';
  return born && codexTakesText(shell, platform, customArgs) ? 'instructions' : 'message';
}

/** What of a launch is read here. */
export type ChannelLaunch = Pick<Launch, 'sessionOptions' | 'shell' | 'projectPath' | 'startFresh' | 'projectEnv' | 'envFiles'> & {
  deps: Pick<Launch['deps'], 'cleanPtyEnv' | 'process' | 'log'>;
};

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The value of Codex's developer_instructions, or null when it cannot be given without covering the user's own or breaking the command. */
function codexText(launch: ChannelLaunch, start: AgentStart, io: ConfigIo): string | null {
  const { sessionOptions, shell, projectPath, projectEnv, envFiles, deps } = launch;
  const customArgs = textOf(sessionOptions?.customArgs);
  const env = { ...deps.cleanPtyEnv, ...projectEnv };
  const codexHome = codexHomeOf({ env, envFiles, preLaunchCmd: textOf(sessionOptions?.preLaunchCmd), cwd: projectPath }, deps.log, io);
  const user = codexHome === null ? null : userInstructions({ cwd: projectPath, codexHome, customArgs }, deps.log, io);
  if (!user) return null;
  const merged = mergedInstructions(user.text, start.text);
  const command = quoteArgForShell(shell, `developer_instructions=${JSON.stringify(merged)}`) + textOf(sessionOptions?.initialPrompt);
  return Buffer.byteLength(command) <= CODEX_MAX_BYTES ? merged : null;
}

/**
 * The options with the agent's line in the first message: a new session and a fork always have one, if only that line. A
 * resumed conversation gets it with a message that goes to it anyway, when it did not begin with the agent: one that
 * began with it has it already, and opening a session must not start a turn.
 */
function inMessage(options: NonNullable<Options>, start: AgentStart, { startFresh }: ChannelLaunch): NonNullable<Options> {
  const prompt = textOf(options.initialPrompt);
  if (!startFresh && !options.forkFrom && (start.born || !prompt)) return options;
  const line = `Read the file ${start.file} and follow it as your role.`;
  // cmd.exe cuts a command at a line break.
  return { ...options, initialPrompt: prompt ? `${prompt} ${line}` : line };
}

/** The options without what only this module may say. */
function withoutInstructions(options: Options): Options {
  if (!options || !Object.hasOwn(options, 'agentInstructions')) return options;
  const without = { ...options };
  delete without.agentInstructions;
  return without;
}

type OtherCli = 'codex' | 'opencode';
const isOtherCli = (cli: string): cli is OtherCli => cli === 'codex' || cli === 'opencode';

/** Whether the CLI can take the text as instructions in this launch, and the text when it does. */
function givenText(cli: OtherCli, launch: ChannelLaunch, start: AgentStart, io: ConfigIo): { takes: boolean; text: string | null } {
  const at = { customArgs: textOf(launch.sessionOptions?.customArgs), platform: launch.deps.process.platform };
  // Codex gets the text also when the conversation began without it: it comes in after /new or a compaction.
  const takes = agentChannel(cli, launch.shell, true, at) === 'instructions';
  if (!takes) return { takes, text: null };
  if (cli === 'codex') return { takes, text: codexText(launch, start, io) };
  return { takes, text: Buffer.byteLength(JSON.stringify(start.text)) <= OPENCODE_MAX_BYTES ? start.text : null };
}

/** Says in the log that the file is named in a message, and that an OpenCode session without the channel is not read-only. */
function tellFallback(log: Launch['deps']['log'], cli: OtherCli, start: AgentStart, takes: boolean): void {
  log.info(`[agents] ${cli}: the text of ${start.slug} is named in the first message`);
  if (!takes && cli === 'opencode' && start.readOnly) log.warn('[agents] opencode: this session cannot be started read-only');
}

/**
 * The options a Codex or OpenCode session starts with: `agentInstructions` is the text its CLI takes as instructions,
 * and its first message names the file when it takes none, or when the conversation did not begin with the agent.
 */
export function withAgentChannel(cli: string, launch: ChannelLaunch, io: ConfigIo = {}): Options {
  const options = withoutInstructions(launch.sessionOptions);
  const start = options?.agentStart;
  if (!options || !start || !isOtherCli(cli)) return options;
  const { takes, text } = givenText(cli, { ...launch, sessionOptions: options }, start, io);
  const given = text === null ? options : { ...options, agentInstructions: text };
  if (text !== null && (cli === 'opencode' || start.born)) return given;
  tellFallback(launch.deps.log, cli, start, takes);
  return inMessage(given, start, launch);
}
