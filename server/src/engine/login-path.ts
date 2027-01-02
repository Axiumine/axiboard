// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Started by a one-line ssh command, the program has the PATH ssh gives: a gh in ~/.local/bin is in none of its folders.
// The engine already asks the user's login shell for its PATH, for the language servers (src/main/lsp/locate.ts): those
// folders join the program's own, behind them, so that what the engine looks for is found as from a login shell.
import { spawn } from 'node:child_process';
import path from 'node:path';
import type { Desktop, ShellRunner } from './desktop.cjs';

/**
 * As execFile, in a session of its own: an interactive shell takes the terminal it finds for itself, and the interface,
 * which reads that terminal, would be stopped.
 */
const apart: ShellRunner = (file, args, options, callback) => {
  // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process -- the user's own shell, as lsp/locate.ts names it
  const child = spawn(file, args, { ...options, detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const said: string[] = [];
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => said.push(chunk));
  child.on('error', (error) => callback(error, ''));
  child.on('close', () => callback(null, said.join('')));
  return child;
};

/** Asked once, at the start, and not waited for: the screen comes first. A shell that says nothing changes nothing. */
export async function followLoginPath(env: NodeJS.ProcessEnv, read: Desktop['readLoginPath']): Promise<void> {
  const login = await read({ run: apart }).catch(() => null);
  if (login === null) return;
  const folders = [env['PATH'] ?? '', login].flatMap((list) => list.split(path.delimiter)).filter(Boolean);
  env['PATH'] = [...new Set(folders)].join(path.delimiter);
}
