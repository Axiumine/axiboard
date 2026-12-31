// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command line of a CLI's session and the environment it runs in.

import { present } from '../../common/unknown-values';
import { postCreatePrefix } from '../worktree-setup';
import { asText } from './open-terminal-plan';
import type { Launch, LaunchHarness, LaunchInput, Made } from './open-terminal-types';

export interface CliCommand {
  command: string;
  accountPrefix: string;
  proxyPrefix: string;
}

interface CliArguments {
  cliArgs: string[];
  launchedSettings: unknown;
}

/**
 * Argv is built by the harness and quoted by the caller, so a value can never be spliced into the command line as shell
 * syntax. Only this code and the folder's own arguments give --settings: no option of a window, a phone or a schedule can.
 */
function cliArguments({ deps, sessionId, projectPath, launchId, startFresh, sessionOptions }: Launch, cli: LaunchHarness, { given }: Made): CliArguments {
  const options = given ? { ...sessionOptions, ...given.options } : sessionOptions;
  const launchInput: LaunchInput = { sessionId: launchId, isNew: startFresh };
  if (options !== undefined) launchInput.options = options;
  const launchedSettings = deps.launchedSessionSettings(cli.id, sessionOptions, projectPath, sessionId);
  if (launchedSettings) launchInput.settings = launchedSettings;
  const cliArgs = present(cli.buildLaunchArgs?.(launchInput), 'launch arguments'); // a harness without them was refused above
  return { cliArgs, launchedSettings };
}

/** The command with what the user's options add around it. The user's shell does the quoting of these two. */
function withUserText({ deps, sessionId, sessionOptions, shell }: Launch, line: string, launchedSettings: unknown): string {
  let claudeCmd = line;
  if (sessionOptions?.customArgs) claudeCmd += ' ' + asText(sessionOptions.customArgs) + deps.guardAgain(shell, sessionOptions, sessionId, launchedSettings);
  if (sessionOptions?.preLaunchCmd) claudeCmd = asText(sessionOptions.preLaunchCmd) + ' ' + claudeCmd;
  return claudeCmd;
}

/** The CLI and its arguments, with what the user's options add; OpenCode's launch script in their place when it has one. */
function cliLine(launch: Launch, cli: LaunchHarness, made: Made): string {
  const { deps, sessionOptions, shell } = launch;
  const { cliArgs, launchedSettings } = cliArguments(launch, cli, made);
  let claudeCmd = cli.binary;
  if (cliArgs.length) claudeCmd += ' ' + deps.quoteArgvForShell(shell, cliArgs);
  claudeCmd = withUserText(launch, claudeCmd, launchedSettings);
  if (!made.opencodeLaunch?.script) return claudeCmd;
  return deps.opencodeTools.command(made.opencodeLaunch, {
    shell,
    binary: cli.binary,
    args: cliArgs,
    customArgs: sessionOptions?.customArgs,
    preLaunchCmd: sessionOptions?.preLaunchCmd,
  });
}

/** The account of the command, and where the conversation that goes on is. */
function accountPrefixOf({ deps, shell, account, conversation }: Launch): string {
  const { accounts } = deps;
  return (account ? deps.claudeAccountPrefix(shell, accounts.configDir(account)) : '') + (conversation ? deps.claudeConversationPrefix(shell, accounts.configDir(conversation.account), conversation.transcript) : '');
}

export function cliCommand(launch: Launch, cli: LaunchHarness, made: Made): CliCommand {
  const { deps, sessionId, shell, envFiles } = launch;
  const line = cliLine(launch, cli, made);
  // The environment files come first, after the user's own startup files
  // (-l -i) and ahead of preLaunchCmd, so its wrapper and the CLI both see
  // the variables. Only bash, zsh and sh (envSourcePrefix). The proxy
  // exclusions come after them.
  const envPrefix = deps.envSourcePrefix(shell, envFiles);
  const proxyPrefix = made.given ? deps.loopbackProxyPrefix(shell, made.given.proxyBypass) : '';
  const accountPrefix = accountPrefixOf(launch);
  let command = envPrefix + postCreatePrefix(sessionId, shell, made.given?.env) + accountPrefix + proxyPrefix + line;
  if (envPrefix) deps.log.info(`[env] ${sessionId} sources ${envFiles.join(', ')}`);

  if (made.mcpServer) command += ' --ide';
  return { command, accountPrefix, proxyPrefix };
}

/** A shell that takes no prefix has the account in its environment. */
function accountInEnv({ deps, launchAccount }: Launch, ptyEnv: Record<string, string>, accountPrefix: string): void {
  if (!launchAccount || accountPrefix) return;
  const configDir = deps.accounts.configDir(launchAccount);
  if (configDir) ptyEnv.CLAUDE_CONFIG_DIR = configDir;
  else delete ptyEnv.CLAUDE_CONFIG_DIR;
}

export function cliEnv(launch: Launch, cli: LaunchHarness, made: Made, { accountPrefix, proxyPrefix }: CliCommand): Record<string, string> {
  const { sessionOptions, deps, sessionId, startFresh, projectEnv } = launch;
  const { given, mcpServer } = made;
  const ptyEnv: Record<string, string> = {
    ...deps.cleanPtyEnv,
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    TERM_PROGRAM: 'iTerm.app',
    TERM_PROGRAM_VERSION: '3.6.6',
    FORCE_COLOR: '3',
    ITERM_SESSION_ID: '1',
    ...projectEnv,
  };
  accountInEnv(launch, ptyEnv, accountPrefix);
  // A harness that cannot be told its session id up front gets to stamp the
  // environment instead, so its transcript can be recognised afterwards.
  // An agent's resumed session too: the conversations it begins are told by it (originTagOf).
  if ((startFresh || sessionOptions?.agentStart) && cli.launchEnv) Object.assign(ptyEnv, cli.launchEnv(sessionId));
  if (mcpServer) {
    ptyEnv.CLAUDE_CODE_SSE_PORT = String(mcpServer.port);
  }
  // Only a session's own token, and only where its CLI looks for it.
  for (const name of Object.keys(ptyEnv).filter((key) => deps.isTokenVar(key))) Reflect.deleteProperty(ptyEnv, name);
  Object.assign(ptyEnv, given?.env);
  if (given && !proxyPrefix) deps.bypassLoopbackProxy(ptyEnv, given.proxyBypass);
  return ptyEnv;
}
