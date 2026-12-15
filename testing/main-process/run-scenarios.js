// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// Runs one scenarios file of this folder under Electron as Node (main.ts needs
// the database, built for Electron's ABI) and gives back what it printed, for
// the test that asked to fail with the child's own report.
const { spawnSync } = require('child_process');
const path = require('path');

const electronBin = require('electron');

/**
 * The environment of the child: the one of the test run, without what makes it a
 * test runner's own child (its results would go to the parent's channel, not to
 * this run) and without the TypeScript loader (boot.js compiles the sources itself).
 */
function childEnv() {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  for (const name of ['NODE_TEST_CONTEXT', 'NODE_OPTIONS', 'TSX_TSCONFIG_PATH']) delete env[name];
  return env;
}

/** @param {string} file the scenarios file's name in testing/main-process */
function runScenarios(file) {
  const result = spawnSync(electronBin, ['--test', '--test-force-exit', path.join(__dirname, file)], {
    cwd: path.join(__dirname, '..', '..'),
    env: childEnv(),
    encoding: 'utf8',
    timeout: 240000,
  });
  const failures = String(result.stdout).split('\n').filter((line) => /^\s*not ok|^# fail [1-9]/.test(line));
  return { status: result.status, report: `${failures.join('\n')}\n${String(result.stdout).slice(-6000)}\n${String(result.stderr).slice(-3000)}` };
}

module.exports = { runScenarios };
