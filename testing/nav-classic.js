// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The mouse's back button (src/renderer/app/nav, TypeScript) as a classic
// script, for the test that ran the legacy nav-history.js and nav-back.js in a
// vm context. Run in a context, it calls installNav(), which does what the
// scripts did when they loaded: listeners on the context's window and document,
// the setting read through window.api, and noteScreen / window.NavBack
// published. The module imports the app's state and the openers (R23c); in
// this bundle those modules are shims that read the page's globals by their
// names when called (testing/module-shims.js), so the context's globals are
// the ones it finds, as when it read them by bare name.
const path = require('node:path');
const { buildWithShims } = require('./module-shims');

/** What nav-back imports that the page's other scripts gave by name: shimmed in this test bundle. */
const SHIMMED = ['app/shell/state', 'app/shell/tabs', 'app/shell/terminal-area', 'terminal/terminal-manager', 'views/project-page/routing', 'views/projects/drawers-render', 'views/plans/controller', 'views/settings/SettingsPanel', 'views/task-manager/island', 'views/projects/helpers-island'];

const GLOBAL = '__axNavModules';

/** @type {string | null} */
let built = null;

/** The classic script: the bundle, then installNav(). */
function navScript() {
  if (built) return built;
  const text = buildWithShims(
    {
      // R23g: and the publisher of its page globals (testing/page-names), run after the install.
      stdin: {
        contents: "export { installNav } from './src/renderer/app/nav/install';\nexport { installNav as publishNav } from './testing/page-names/app/nav/install';\n",
        resolveDir: path.resolve(__dirname, '..'),
        loader: 'ts',
        sourcefile: 'nav-entry.ts',
      },
      absWorkingDir: path.resolve(__dirname, '..'),
      bundle: true,
      format: 'iife',
      globalName: GLOBAL,
      platform: 'browser',
      target: 'es2022',
      tsconfig: path.resolve(__dirname, '../tsconfig.renderer.json'),
      logLevel: 'silent',
    },
    SHIMMED,
  );
  built = `${text}\n;${GLOBAL}.installNav();\n;${GLOBAL}.publishNav(globalThis.window || globalThis);\n`;
  return built;
}

module.exports = { navScript };
