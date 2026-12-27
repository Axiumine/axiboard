// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's post-create command in a worktree an agent asked for (start_session): it runs in the new session's terminal, in
// front of the CLI. It is held here, in memory, and never goes in a launch's options: those are saved and given again when a
// session is started anew, and a window may write in them what it likes.

import { isTokenVar } from './session-mcp-config';
import { isPosixShell, quoteArgForShell } from './shell-profiles';

export interface WorktreeSetup {
  command: string;
  mainPath: string;
  worktreePath: string;
  branch: string;
}

const held = new Map<string, WorktreeSetup>();
const awaiting = new Set<string>(); // sessions whose CLI may still wait for its command

/** Holds `setup` for the launch of this session while `launch` runs, and lets it go after. */
export async function withSetup<T>(sessionId: string, setup: WorktreeSetup | undefined, launch: () => Promise<T>): Promise<T> {
  if (setup) held.set(sessionId, setup);
  try {
    return await launch();
  } finally {
    held.delete(sessionId);
  }
}

/**
 * Whether a session's CLI may still wait for its post-create command: from the launch until it is first seen at work. A line
 * typed into the terminal before would reach the CLI ending in a new line and not in an Enter, and stay there unsent.
 */
export function awaitsPostCreate(sessionId: string, isAtWork: boolean): boolean {
  if (isAtWork) awaiting.delete(sessionId);
  return awaiting.has(sessionId);
}

/**
 * Takes the held setup (once) and gives the shell text for it, or ''. The command runs in a shell of its own, without the
 * session's tokens and without TERM_PROGRAM (its progress would read as the CLI at work), and with nothing to read. The trap
 * keeps a Ctrl+C that stops it from closing the session's shell, and the `if` keeps a `set -e` of a local.sh from doing so
 * when it fails: the CLI starts in every case, with the exit status in AXIBOARD_POST_CREATE_EXIT. The terminal's suspend key is
 * off meanwhile: on a Ctrl+Z zsh drops the rest of the line, CLI included, and `trap '' TSTP` is refused by an interactive zsh.
 */
export function postCreatePrefix(sessionId: string, shell: string, tokenEnv: Record<string, unknown> | undefined, platform: string = process.platform): string {
  const setup = held.get(sessionId);
  held.delete(sessionId);
  awaiting.delete(sessionId);
  if (!setup || platform === 'win32' || !isPosixShell(shell)) return '';
  awaiting.add(sessionId);
  const quoted = (value: string): string => quoteArgForShell(shell, value);
  const unset = ['TERM_PROGRAM', 'TERM_PROGRAM_VERSION', ...Object.keys(tokenEnv ?? {}).filter(isTokenVar)].map((name) => `-u ${name}`).join(' ');
  const set = `AXIBOARD_WORKTREE=${quoted(setup.worktreePath)} AXIBOARD_MAIN_WORKTREE=${quoted(setup.mainPath)} AXIBOARD_BRANCH=${quoted(setup.branch)}`;
  const run = `env ${unset} ${set} ${quoted(shell)} -c ${quoted(setup.command)} </dev/null`;
  const keepTty = 'axiboard_tty=$(stty -g 2>/dev/null) || :; stty susp undef 2>/dev/null || :';
  const restoreTty = 'stty "$axiboard_tty" 2>/dev/null || :';
  const status = 'then export AXIBOARD_POST_CREATE_EXIT=0; else export AXIBOARD_POST_CREATE_EXIT=$?; fi';
  return `trap ':' INT; ${keepTty}; if ${run}; ${status}; ${restoreTty}; trap - INT; `;
}
