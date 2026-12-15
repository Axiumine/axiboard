// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// Runs one scenarios file of this folder under Electron as Node (main.ts needs
// the database, built for Electron's ABI) and gives back what it printed, for
// the test that asked to fail with the child's own report.
const { spawnSync } = require('child_process');
const path = require('path');

const electronBin = require('electron');

/** @param {string} file the scenarios file's name in testing/main-process */
function runScenarios(file) {
  const result = spawnSync(electronBin, ['--test', '--test-force-exit', path.join(__dirname, file)], {
    cwd: path.join(__dirname, '..', '..'),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: 240000,
  });
  const failures = String(result.stdout).split('\n').filter((line) => /^\s*not ok|^# fail [1-9]/.test(line));
  return { status: result.status, report: `${failures.join('\n')}\n${String(result.stdout).slice(-6000)}\n${String(result.stderr).slice(-3000)}` };
}

module.exports = { runScenarios };
