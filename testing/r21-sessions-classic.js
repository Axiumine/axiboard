// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// R21's island for the Sessions tab's list (views/sidebar/sessions-install.ts: renderProjects,
// renderFlatSessions, isSessionRunning, the stars, session-list and search-results names, from legacy
// sidebar.js, session-list.js and search-results.js) as one classic script, for the tests that load a
// legacy page whole without its islands bundle (golden.loadLegacy beforeScripts): it publishes the
// names as islands-index.js does on the real page.
// Built in a child process: esbuild cannot run inside vitest's jsdom environment.
const path = require('node:path');

const VIEWS = path.resolve(__dirname, '../src/renderer/views');

/** @type {string | null} */
let built = null;

/** The IIFE that installs the Sessions list's page globals (built once). */
function r21IslandsScript() {
  // R23: the page modules the list imports (the app shell, the project helpers...) reach the page's
  // globals in these tests, as the bare names did (testing/forward-globals.js).
  if (!built) {
    built = require('./forward-globals').buildClassic({
      // R23g: followed by the publishers of the install's page globals (testing/page-names).
      contents: require('./page-names').withPublishers("import { installSidebarSessions } from './sidebar/sessions-install';\ninstallSidebarSessions();\n", VIEWS),
      resolveDir: VIEWS,
      define: { 'process.env.NODE_ENV': '"development"' },
    });
  }
  return built;
}

module.exports = { r21IslandsScript };
