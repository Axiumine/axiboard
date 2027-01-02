// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// Runs one scenarios file of this folder under Electron as Node (main.ts needs
// the database, built for Electron's ABI) and gives back what it printed, for
// the test that asked to fail with the child's own report.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Required outside Electron, the module is the path of its program.
const electronBin = String(require('electron'));

/**
 * The environment of the child: the one of the test run, without what makes it a
 * test runner's own child (its results would go to the parent's channel, not to
 * this run) and without the TypeScript loader (boot.js compiles the sources itself).
 */
function childEnv() {
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  for (const name of ['NODE_TEST_CONTEXT', 'NODE_OPTIONS', 'TSX_TSCONFIG_PATH']) delete env[name];
  // The scenarios start the app and never quit it: testing/hang-guard.cjs ends the file once all of its tests are done.
  env.AXIBOARD_TEST_LEFT_OPEN = 'expected';
  env.AXIBOARD_TEST_GRACE_MS = '5000';
  return env;
}

// The files this folder's scenarios cover and no other test runs: main.ts and the parts of src/main/app its startup is split into.
const PARTS = [
  'activity-sweeps',
  'alerts-boot',
  'app-ipc-wiring',
  'app-menu',
  'as-declared',
  'claude-accounts-wiring',
  'cli-tools-wiring',
  'data-boot',
  'files-boot',
  'files-wiring',
  'folder-trust',
  'guarded',
  'knowledge-wiring',
  'launch-boot',
  'lifecycle-boot',
  'lsp-wiring',
  'main-state',
  'main-window',
  'opened-files-state',
  'own-windows',
  'owned-session',
  'page-tools-wiring',
  'phone-files',
  'phone-methods',
  'process-usage-wiring',
  'projects-ipc-wiring',
  'remote-boot',
  'repo-wiring',
  'session-boot',
  'session-pty-boot',
  'settings-wiring',
  'voice-boot',
  'watch-boot',
  'window-boot',
  'window-keeping',
];
const OWN = ['/src/main/main.ts', ...PARTS.map((name) => `/src/main/app/${name}.ts`)];
const isOwn = (/** @type {string} */ url) => OWN.some((end) => url.endsWith(end));

/**
 * Under a coverage run (c8 sets NODE_V8_COVERAGE) the child writes its V8 coverage to a folder of its own, and only what it
 * measured of OWN is handed on to the run's. boot.js compiles every source its own way, not as tsx does, so the other
 * modules it loads have other code at the same path than the one the rest of the run measures: merged by path, the two
 * would spoil each other's figures.
 */
function keepMainCoverage(/** @type {string} */ from, /** @type {string} */ into) {
  for (const name of fs.readdirSync(from)) {
    /** @type {{ result: { url: string }[]; 'source-map-cache'?: Record<string, unknown> }} */
    const report = JSON.parse(fs.readFileSync(path.join(from, name), 'utf8'));
    const result = report.result.filter((script) => isOwn(script.url));
    const cache = Object.fromEntries(Object.entries(report['source-map-cache'] ?? {}).filter(([url]) => isOwn(url)));
    if (result.length > 0) fs.writeFileSync(path.join(into, `main-process-${process.pid}-${name}`), JSON.stringify({ ...report, result, 'source-map-cache': cache }));
  }
}

/** @param {string} file the scenarios file's name in testing/main-process */
function runScenarios(file) {
  const env = childEnv();
  const coverage = process.env.NODE_V8_COVERAGE;
  const own = coverage ? fs.mkdtempSync(path.join(os.tmpdir(), 'main-process-v8-')) : null;
  if (own) env.NODE_V8_COVERAGE = own;
  // Never --test-force-exit: it ends a file before all of its tests have run, and says nothing of those it left out.
  const flags = ['--test', '--test-timeout=600000', `--require=${path.join(__dirname, '..', 'hang-guard.cjs')}`];
  const result = spawnSync(electronBin, [...flags, path.join(__dirname, file)], {
    cwd: path.join(__dirname, '..', '..'),
    env,
    encoding: 'utf8',
    timeout: 240000,
  });
  if (own && coverage) {
    keepMainCoverage(own, coverage);
    fs.rmSync(own, { recursive: true, force: true });
  }
  const failures = String(result.stdout)
    .split('\n')
    .filter((line) => /^\s*not ok|^# fail [1-9]/.test(line));
  return { status: result.status, report: `${failures.join('\n')}\n${String(result.stdout).slice(-6000)}\n${String(result.stderr).slice(-3000)}` };
}

module.exports = { runScenarios };
