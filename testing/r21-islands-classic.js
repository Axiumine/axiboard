// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// R21's drop zone over the sidebar (#sidebar-drop-overlay, views/sidebar/files-drop.tsx) as one
// classic script, for the tests that load index.html in jsdom without its islands bundle
// (golden.loadLegacy over the index page): until R21 the zone was static markup of index.html, now
// the islands render it at the end of #sidebar (installSidebarWindow, at DOMContentLoaded). Run it
// in beforeScripts and the page's body is the real page's again. Only the zone: the tooltips and
// the undock buttons came from scripts (sidebar-tips.js, sidebar-undock.js) a page names itself.
// Built in a child process: esbuild cannot run inside vitest's jsdom environment.
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const VIEWS = path.resolve(__dirname, '../src/renderer/views');

const BUILD = `
const { buildSync } = require('esbuild');
const result = buildSync({
  stdin: {
    contents: "import { startSidebarFileDrop } from './sidebar/files-drop';\\nstartSidebarFileDrop();\\n" + require(${JSON.stringify(path.join(__dirname, 'page-vendors-window.js'))}).bindSource(),
    resolveDir: ${JSON.stringify(VIEWS)},
    loader: 'ts',
    sourcefile: 'r21-islands-classic.ts',
  },
  // R23g: the xterm packages are stand-ins over the page's globals (testing/xterm-globals.js).
  alias: require(${JSON.stringify(path.join(__dirname, 'xterm-globals.js'))}).xtermAliases(),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  write: false,
  logLevel: 'silent',
});
process.stdout.write(result.outputFiles[0].text);
`;

/** @type {string | null} */
let built = null;

/** The IIFE that renders the drop zone into the page's #sidebar (built once). */
function r21DropZoneScript() {
  if (!built) {
    const env = { ...process.env };
    delete env.NODE_OPTIONS; // plain node: esbuild needs nothing else
    const run = spawnSync(process.execPath, ['-e', BUILD], { cwd: path.resolve(__dirname, '..'), env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (run.status !== 0) throw new Error(`r21-islands-classic: cannot build the drop zone: ${run.stderr}`);
    built = run.stdout;
  }
  return built;
}

/**
 * For a page that loads index.html's markup (golden.loadLegacy beforeScripts): the drop zone the
 * islands render at the end of #sidebar, where index.html had it as markup before R21.
 * @param {{ eval(code: string): unknown }} win the page's window
 */
function r21InstallDropZone(win) {
  win.eval(r21DropZoneScript());
}

module.exports = { r21DropZoneScript, r21InstallDropZone };
