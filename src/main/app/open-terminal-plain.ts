// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The start of a plain terminal: an interactive login shell, no CLI.

import { reattachIfOpened } from './open-terminal-undo';
import type { Launch, Made, Started } from './open-terminal-types';

interface ShellStart {
  args: string[];
  env: Record<string, string | undefined>;
  files: string[];
}

/** The shell's arguments and environment: the environment files are sourced at the end of its own startup, through the startup files of shell-env.js. */
function shellStart({ deps, sessionId, shell, shellExtraArgs, isWsl, account, envFiles }: Launch, terminalEnv: Record<string, string>): ShellStart {
  const { shellEnv, accounts, log } = deps;
  const terminalLaunch: ShellStart = { args: deps.shellArgs(shell, undefined, shellExtraArgs), env: terminalEnv, files: [] };
  // The project's Claude account last, for a `claude` typed here.
  const accountText = account && !isWsl ? deps.claudeAccountPrefix(shell, accounts.configDir(account)) : '';
  if (!(envFiles.length || accountText) || isWsl) return terminalLaunch;
  try {
    const files = accountText ? [...envFiles, shellEnv.ensureAccountFile(deps.shellEnvWrapperDir(), accountText)] : envFiles;
    const sourcing = shellEnv.terminalEnvLaunch(shell, files, { wrapperDir: deps.shellEnvWrapperDir(), env: terminalEnv, args: terminalLaunch.args });
    if (sourcing.files.length) log.info(`[env] ${sessionId} sources ${sourcing.files.join(', ')}`);
    return sourcing;
  } catch (err) {
    log.error('[env] terminal startup files failed', err);
    return terminalLaunch;
  }
}

export function startPlain(launch: Launch, made: Made): Started {
  const reattached = reattachIfOpened(launch, made);
  if (reattached) return { answer: reattached };

  const { deps, sessionId, projectPath, sessionOptions, shell, isWsl } = launch;
  // Do not inherit Claude Code's nested-session marker if Axiboard was
  // itself launched from Claude; this is the user's shell and `claude`
  // should resolve normally from their profile/PATH.
  const terminalEnv: Record<string, string> = {
    ...deps.cleanPtyEnv,
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    TERM_PROGRAM: 'iTerm.app',
    TERM_PROGRAM_VERSION: '3.6.6',
    FORCE_COLOR: '3',
    ITERM_SESSION_ID: '1',
  };
  delete terminalEnv.CLAUDECODE;
  const terminalLaunch = shellStart(launch, terminalEnv);
  const pty = deps.spawnSessionPty(
    shell,
    terminalLaunch.args,
    {
      name: 'xterm-256color',
      cols: 120,
      rows: 30,
      cwd: isWsl ? deps.os.homedir() : projectPath,
      env: terminalLaunch.env,
    },
    {
      sid: sessionId,
      kind: 'terminal',
      shell: deps.path.basename(shell),
      projectPath,
      projectId: sessionOptions?.projectId,
      trackId: sessionOptions?.trackId,
    },
  );
  return { pty };
}
