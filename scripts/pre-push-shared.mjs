#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pre-push hook (.githooks/pre-push): when the commits being pushed change
// shared/, the modules the phone app uses too, and the phone app's repository
// is cloned beside this one (../axiboard-mobile, with its packages installed),
// its typecheck and its tests run against them first, and the push stops when
// they fail. Then the phone app takes them with `npm run shared:pin` there.
// Without that repository beside this one, there is nothing to check.
//
// git gives the hook one line per ref: <local ref> <local sha> <remote ref> <remote sha>.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MOBILE = join(ROOT, '..', 'axiboard-mobile');
const ZERO = /^0+$/;

/**
 * @param {string[]} args
 * @param {string} root the repository
 */
const git = (args, root) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/** The files the pushed commits change, against what the remote has (or, for a new branch, against origin/main). */
function changedFiles(/** @type {string} */ local, /** @type {string} */ remote, /** @type {string} */ root) {
  if (!ZERO.test(remote)) {
    try { return git(['diff', '--name-only', `${remote}..${local}`], root).split('\n'); } catch { /* the remote's commit is not here */ }
  }
  for (const base of ['origin/main']) {
    try { return git(['diff', '--name-only', `${base}...${local}`], root).split('\n'); } catch { /* that branch is not here */ }
  }
  return git(['ls-tree', '-r', '--name-only', local], root).split('\n');
}

/**
 * Whether any ref of the push changes a file of shared/.
 * @param {string[]} lines the refs git gives the hook
 * @param {string} root the repository
 */
function touchesShared(lines, root) {
  return lines.some((line) => {
    const [, local, , remote] = line.split(' ');
    return local && !ZERO.test(local) && changedFiles(local, remote, root).some((file) => file.startsWith('shared/'));
  });
}

/**
 * The phone app's typecheck and tests, against the shared modules. Returns the exit code.
 * @param {string} mobile the phone app's repository
 * @param {(line: string) => void} log
 * @param {(line: string) => void} error
 */
function checkPhoneApp(mobile, log, error) {
  if (!existsSync(join(mobile, 'node_modules'))) {
    log('pre-push: shared/ changes; the phone app is not beside this repository (../axiboard-mobile with npm ci done), so it is not checked');
    return 0;
  }

  log('pre-push: shared/ changes: the phone app\'s typecheck and tests, against them');
  for (const script of ['typecheck', 'test']) {
    const run = spawnSync('npm', ['run', script, '--silent'], { cwd: mobile, stdio: 'inherit', shell: process.platform === 'win32' });
    if (run.status !== 0) {
      error(`pre-push: the phone app's ${script} fails with these shared modules: fix it, or push with --no-verify`);
      return 1;
    }
  }
  log('pre-push: the phone app is fine with them; once pushed, run npm run shared:pin in ../axiboard-mobile');
  return 0;
}

/**
 * The hook. Returns the exit code.
 * @param {{ input?: string, root?: string, mobile?: string, log?: (line: string) => void, error?: (line: string) => void }} [options]
 */
export function main({ input = readFileSync(0, 'utf8'), root = ROOT, mobile = MOBILE, log = console.log, error = console.error } = {}) {
  const lines = input.split('\n').filter(Boolean);
  return touchesShared(lines, root) ? checkPhoneApp(mobile, log, error) : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
