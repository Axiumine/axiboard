// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/install-hooks.mjs (npm install's setting of core.hooksPath), against folders made on the spot.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'install-hooks.mjs');

test('install-hooks points core.hooksPath of a clone at .githooks, and ignores a folder that is not one', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'install-hooks-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const clone = path.join(dir, 'clone');
  const plain = path.join(dir, 'plain');
  fs.mkdirSync(clone);
  fs.mkdirSync(plain);
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook
  const git = (...args) => execFileSync('git', ['-C', clone, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  const env = { ...process.env, GIT_CEILING_DIRECTORIES: dir };

  assert.equal(spawnSync(process.execPath, [SCRIPT], { cwd: clone, env }).status, 0);
  assert.equal(git('config', 'core.hooksPath'), '.githooks');
  assert.equal(spawnSync(process.execPath, [SCRIPT], { cwd: plain, env }).status, 0);
  assert.equal(fs.existsSync(path.join(plain, '.git')), false);
});
