// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs a program for the scripts of the quality gates (qodana.mjs, semgrep.mjs): no shell, output kept, never an exception.
import { spawnSync } from 'node:child_process';

/** @typedef {{ status: number | null, stdout: string, stderr: string }} RunResult */
/** @typedef {(command: string, args: string[]) => RunResult} RunProgram */

/**
 * Runs a program, no shell, and answers its status (null when it did not start) and what it printed. Git's own variables
 * (GIT_DIR, GIT_INDEX_FILE: a hook sets them) are not passed on: they would point `git -C` at the wrong repository.
 * @param {string} command
 * @param {string[]} args
 * @returns {RunResult}
 */
export function run(command, args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const result = spawnSync(command, args, {
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 30_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}
