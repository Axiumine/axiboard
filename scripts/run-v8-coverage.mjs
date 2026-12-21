#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs a command with V8's coverage written where `c8 report` reads it (coverage/node/tmp), and makes no report.
//
//   node scripts/run-v8-coverage.mjs <command> [args...]     (npm run test:coverage, before the dedupe)
//
// `c8 <command>` does the same and then reports at once, from every raw file loaded together. That report is written over by
// the `c8 report` that follows the dedupe, and on the node suite (about 2,500 processes, 3.1 GB of raw data) it was what ran
// the release out of memory. Like c8, it empties the folder first, and its exit status is the command's.
// Exit status: the command's (1 when a signal ended it), 2 when no command is given.
import { mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const COVERAGE_DIR = join('coverage', 'node', 'tmp');

/**
 * Runs `argv` (a command and its arguments) with V8's coverage in a clean folder. `given` is for tests: `cwd`, `log`.
 * @param {string[]} argv
 * @param {{ cwd?: string, log?: (line: string) => void }} [given]
 */
export function run(argv, given = {}) {
  const { cwd = process.cwd(), log = console.error } = given;
  const [command, ...args] = argv;
  if (!command) {
    log('run-v8-coverage: no command to run');
    return 2;
  }
  const dir = join(cwd, COVERAGE_DIR);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const done = spawnSync(command, args, { cwd, stdio: 'inherit', env: { ...process.env, NODE_V8_COVERAGE: dir } });
  return done.status ?? 1;
}

// Run, not imported.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = run(process.argv.slice(2));
}
