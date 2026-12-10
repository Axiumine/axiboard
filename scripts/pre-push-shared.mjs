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

/** @param {string[]} args */
const git = (args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/** The files the pushed commits change, against what the remote has (or, for a new branch, against origin/dev, else origin/main). */
function changedFiles(/** @type {string} */ local, /** @type {string} */ remote) {
  if (!ZERO.test(remote)) {
    try { return git(['diff', '--name-only', `${remote}..${local}`]).split('\n'); } catch { /* the remote's commit is not here */ }
  }
  for (const base of ['origin/dev', 'origin/main']) {
    try { return git(['diff', '--name-only', `${base}...${local}`]).split('\n'); } catch { /* that branch is not here */ }
  }
  return git(['ls-tree', '-r', '--name-only', local]).split('\n');
}

const lines = readFileSync(0, 'utf8').split('\n').filter(Boolean);
const touchesShared = lines.some((line) => {
  const [, local, , remote] = line.split(' ');
  return local && !ZERO.test(local) && changedFiles(local, remote).some((file) => file.startsWith('shared/'));
});

if (!touchesShared) process.exit(0);
if (!existsSync(join(MOBILE, 'node_modules'))) {
  console.log('pre-push: shared/ changes; the phone app is not beside this repository (../axiboard-mobile with npm ci done), so it is not checked');
  process.exit(0);
}

console.log('pre-push: shared/ changes: the phone app\'s typecheck and tests, against them');
for (const script of ['typecheck', 'test']) {
  const run = spawnSync('npm', ['run', script, '--silent'], { cwd: MOBILE, stdio: 'inherit', shell: process.platform === 'win32' });
  if (run.status !== 0) {
    console.error(`pre-push: the phone app's ${script} fails with these shared modules: fix it, or push with --no-verify`);
    process.exit(1);
  }
}
console.log('pre-push: the phone app is fine with them; once pushed, run npm run shared:pin in ../axiboard-mobile');
