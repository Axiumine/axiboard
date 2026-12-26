// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// theme-boot.js in memory: src/renderer/theme/boot.ts built the way
// scripts/build-renderer.mjs builds out/renderer/theme-boot.js (one classic
// script, esbuild IIFE), for the tests that run a page's head in jsdom. Built
// in a child process: esbuild cannot run inside vitest's jsdom environment.
'use strict';
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const APP_DIR = path.join(__dirname, '..');
const BUILD = `
const { buildSync } = require('esbuild');
const result = buildSync({
  absWorkingDir: process.cwd(),
  entryPoints: ['src/renderer/theme/boot.ts'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome140',
  tsconfig: 'tsconfig.renderer.json',
  write: false,
  logLevel: 'silent',
});
process.stdout.write(result.outputFiles[0].text);
`;
/** @type {string | null} */
let code = null;

/** theme-boot.js's text (built once per process). */
function themeBootSource() {
  if (code === null) {
    const env = { ...process.env };
    delete env.NODE_OPTIONS; // plain node: esbuild needs nothing else
    const run = spawnSync(process.execPath, ['-e', BUILD], { cwd: APP_DIR, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (run.status !== 0) throw new Error(`theme-boot.js could not be built: ${run.stderr}`);
    code = run.stdout;
  }
  return code;
}

module.exports = { themeBootSource };
