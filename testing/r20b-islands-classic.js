// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// R20b's island (the project page shell: the main area, folder git, the Overview page, the project
// window, track cards, Plan and Todos, Settings and the Move popover, from legacy
// projects-view.js and project-window.js) as one classic script, for the tests that load a legacy
// page whole without its islands bundle (golden.loadLegacy over index.html): run right after
// R20a's script (testing/r20a-islands-classic.js), it publishes the names of those two scripts as
// islands-index.js does on the real page.
// Built in a child process: esbuild cannot run inside vitest's jsdom environment.
const fs = require('node:fs');
const path = require('node:path');

const VIEWS = path.resolve(__dirname, '../src/renderer/views');
const LEGACY_DIR = path.resolve(__dirname, '../src/renderer/legacy');
const { legacyOrClassic } = require('./classic/pages');
/** The two classic scripts R20b removes: the islands bundle publishes what they declared. */
const REMOVED = ['projects-view.js', 'project-window.js'];

/** @type {string | null} */
let built = null;

/** The entry of the project page's island (the two scripts' names), with what the Overview's grid takes from the page. */
const ENTRY = "import { installProjectPage } from './project-page/install';\nimport { installOverviewGrid } from './overview/grid-island';\ninstallProjectPage();\ninstallOverviewGrid();\n";
/** The entry of project-window.js's part alone. */
const WINDOW_ENTRY = "import { installProjectWindow } from './project-page/project-window';\ninstallProjectWindow();\n";

/**
 * The script that installs the project page's facades. After R20a's script (testing/r20a-islands-classic.js) it runs
 * the installProjectPage that script carries, so the two share one React and one list-env (the track cards render
 * R20a's <SessionRow>); without it, the IIFE of its own (built once).
 */
function r20bIslandsScript() {
  if (!built) built = build(require('./page-names').withPublishers(ENTRY, VIEWS));
  return `if (typeof globalThis.__installProjectPageShared === 'function') globalThis.__installProjectPageShared();\nelse {\n${built}\n}\n`;
}

/** @type {string | null} */
let builtWindow = null;

/** The IIFE that runs only project-window.js's part (PROJECT_WINDOW and PROJECT_WINDOW_RUN, from the page's address), built once. */
function r20bProjectWindowScript() {
  if (!builtWindow) {
    builtWindow = build(require('./page-names').withPublishers(WINDOW_ENTRY, VIEWS));
  }
  return builtWindow;
}

/**
 * Builds an entry (an IIFE, in a child process: esbuild cannot run inside vitest's jsdom). R23: the
 * page modules it imports reach the page's globals, and the page's boundaries are their test doubles,
 * as the bare names were (testing/forward-globals.js). @param {string} contents
 */
function build(contents) {
  return require('./forward-globals').buildClassic({ contents, resolveDir: VIEWS, define: { 'process.env.NODE_ENV': '"development"' } });
}

/** Does the legacy script `name` (projects-view.js, project-window.js) still exist? @param {string} name */
const legacyExists = (name) => fs.existsSync(legacyOrClassic(LEGACY_DIR, name));

/**
 * For a page that loads index.html's scripts (golden.loadLegacy beforeScripts), after R20a's script: once legacy
 * projects-view.js is gone, installs what it and project-window.js declared, as islands-index.js does on the real
 * page. While the file exists it does nothing (the legacy script declares them).
 * @param {{ eval(code: string): unknown }} win the page's window
 */
function r20bInstallIslands(win) {
  if (!legacyExists('projects-view.js')) win.eval(r20bIslandsScript());
}

/**
 * A list of page scripts without the ones R20b removed (a page that names its scripts: the removed ones are not on disk
 * any more, and r20bInstallIslands / r20bInstallProjectWindow give what they declared).
 * @param {string[]} names
 */
function r20bScripts(names) {
  return names.filter((name) => !REMOVED.includes(name) || legacyExists(name));
}

/**
 * For a page that loaded project-window.js alone: once it is gone, runs its part of the bundle (PROJECT_WINDOW from the
 * page's address). While the file exists it does nothing.
 * @param {{ eval(code: string): unknown }} win the page's window
 */
function r20bInstallProjectWindow(win) {
  if (!legacyExists('project-window.js')) win.eval(r20bProjectWindowScript());
}

module.exports = { r20bIslandsScript, r20bProjectWindowScript, r20bInstallIslands, r20bInstallProjectWindow, r20bScripts };
