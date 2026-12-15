#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
const { execSync, execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

/** Fetches Electron's binary, then installs the native dependencies for it. */
function installNativeDependencies() {
  // Electron 42 and later no longer download themselves at install: fetch the
  // binary now, for the tests and the licences that read it.
  execFileSync(process.execPath, [require.resolve('electron/install.js')], { stdio: 'inherit' });

  // Install native dependencies for Electron
  try {
    execSync('npx electron-builder install-app-deps', { stdio: 'inherit' });
  } catch (err) {
    console.error('electron-builder install-app-deps failed:', /** @type {Error} */ (err).message);
    // Fallback: rebuild only better-sqlite3 for Electron (node-pty uses prebuilds)
    console.log('Attempting fallback: rebuilding better-sqlite3 for Electron...');
    try {
      execSync('npx @electron/rebuild -f -m . -o better-sqlite3', { stdio: 'inherit' });
      console.log('Fallback rebuild succeeded.');
    } catch (err2) {
      console.error('Fallback rebuild also failed:', /** @type {Error} */ (err2).message);
    }
  }
}

/**
 * macOS/Linux: ad-hoc codesign native modules & fix node-pty permissions.
 * @param {string} [root] the folder whose node_modules to go through
 */
function prepareNativeModules(root = path.join(__dirname, '..')) {
  // Ad-hoc codesign all .node files so macOS doesn't block them
  try {
    const nodeModules = path.join(root, 'node_modules');
    findFiles(nodeModules, '.node').forEach(file => {
      try {
        codesignFile(file);
      } catch {}
    });
  } catch {}

  // Ensure node-pty spawn-helper is executable
  const spawnHelperGlob = path.join(
    root, 'node_modules', 'node-pty', 'prebuilds'
  );
  if (fs.existsSync(spawnHelperGlob)) {
    try {
      findFiles(spawnHelperGlob, 'spawn-helper').forEach(file => {
        fs.chmodSync(file, 0o755);
      });
    } catch {}
  }
}

if (require.main === module) {
  installNativeDependencies();
  if (process.platform !== 'win32') prepareNativeModules();
}

/**
 * Every file under dir whose name ends with suffix.
 * @param {string} dir
 * @param {string} suffix
 * @returns {string[]}
 */
function findFiles(dir, suffix) {
  /** @type {string[]} */
  const results = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...findFiles(full, suffix));
      } else if (entry.name.endsWith(suffix)) {
        results.push(full);
      }
    }
  } catch {}
  return results;
}

/**
 * @param {string} file
 * @param {(command: string, args: string[], options: { stdio: 'ignore' }) => unknown} [sign]
 */
function codesignFile(file, sign = execFileSync) {
  sign('codesign', ['--sign', '-', '--force', file], { stdio: 'ignore' });
}

module.exports = { findFiles, codesignFile, installNativeDependencies, prepareNativeModules };
