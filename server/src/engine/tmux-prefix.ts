// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prefix of the tmux around the program, if it runs in one: tmux takes that key before the program sees it.
import { execFile } from 'node:child_process';

/** A key with ctrl or alt, as tmux says it: 'C-b', 'M-a'; some versions put a backslash before it. */
const HELD = /^([CM])-\\?(\S)$/;
/** A tmux that does not answer in this long is not waited for: the screen waits for this. */
const ANSWER_MS = 500;

/** The key as it is named here (ui/hooks.ts, keyName); null for any other. */
function keyOfTmux(said: string): string | null {
  const found = HELD.exec(said.trim());
  if (!found) return null;
  const held = found[1] === 'C' ? 'ctrl' : 'alt';
  return `${held}+${String(found[2]).toLowerCase()}`;
}

/** Asked of tmux itself, once. null outside tmux, and where it does not say. */
export function tmuxPrefix(env: NodeJS.ProcessEnv, program = 'tmux'): Promise<string | null> {
  if (!env['TMUX']) return Promise.resolve(null);
  return new Promise((resolve) => {
    // env finds it on the PATH of `env`, as a shell would.
    execFile('/usr/bin/env', [program, 'show-options', '-gv', 'prefix'], { env, timeout: ANSWER_MS }, (error, stdout) => resolve(error ? null : keyOfTmux(stdout)));
  });
}
