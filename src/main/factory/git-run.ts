// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-run.ts: the `git(args, cwd)` the factory's git operations (git-ops.ts) are built on. It starts git as the rest of the
// app does (git-exec.ts) and always resolves: a command that fails answers its exit code and its error output, and the
// caller decides whether that is an answer or a failure.
import { execGit } from '../git-exec';

/** How a git command ended. */
export interface GitOutput {
  code: number;
  stdout: string;
  stderr: string;
}

/** What a diff of a big change may print, in bytes. */
const MAX_BUFFER = 64 * 1024 * 1024;

/** The code of a command that failed without an exit code of its own (git is missing, it ran out of room or of time). */
const NO_CODE = -1;

/**
 * What goes before every command: the person's own git config may say `color.ui=always`, and escape codes in a diff or in the
 * output the factory parses would garble both. A `-c` beats the config files, and the factory never wants colour.
 */
const NO_COLOR = ['-c', 'color.ui=never'];

/** `git` over `exec` (git-exec.ts execGit): resolves with the exit code, never rejects. */
export function createGitRunner(exec: typeof execGit): (args: string[], cwd: string) => Promise<GitOutput> {
  return (args, cwd) =>
    new Promise((resolve) => {
      exec(
        [...NO_COLOR, ...args],
        cwd,
        (err, stdout, stderr) => {
          if (err === null) resolve({ code: 0, stdout, stderr });
          else resolve({ code: typeof err.code === 'number' ? err.code : NO_CODE, stdout, stderr: stderr === '' ? err.message : stderr });
        },
        { maxBuffer: MAX_BUFFER },
      );
    });
}

export const runGit = createGitRunner(execGit);
