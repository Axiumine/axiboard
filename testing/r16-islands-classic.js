// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// R16's islands (session dialogs and SessionConfigForm, scheduled tasks and the
// squad dialog, the project flows and snooze, the New project dialog) as one
// classic script, for the tests that load a legacy page whole without its
// islands bundle (golden.loadLegacy over index.html): run before the page's
// scripts, it publishes their globals as islands-index.js does on the real page.
const path = require('node:path');
const { must } = require('./must.ts');

const VIEWS = path.resolve(__dirname, '../src/renderer/views');

/** @type {string | null} */
let built = null;

/** The IIFE that installs R16's facades (built once). */
function r16IslandsScript() {
  if (built) return built;
  const esbuild = require('esbuild');
  const result = esbuild.buildSync({
    stdin: {
      // R23g: followed by the publishers of the installs' page globals (testing/page-names).
      contents:
        require('./page-names').withPublishers(
          [
            "import { installProjectFlows } from './project-flows/island';",
            "import { installNewProjectDialog } from './new-project/island';",
            "import { installDialogs } from './dialogs/island';",
            "import { installSchedulesIsland } from './schedules/island';",
            'installProjectFlows();',
            'installNewProjectDialog();',
            'installDialogs();',
            'installSchedulesIsland();',
          ].join('\n'),
          VIEWS,
        ) + require('./page-vendors-window').bindSource(),
      resolveDir: VIEWS,
      loader: 'ts',
      sourcefile: 'r16-islands-classic.ts',
    },
    // R23g: the xterm packages are stand-ins over the page's globals (testing/xterm-globals.js).
    alias: require('./xterm-globals').xtermAliases(),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"development"' },
    write: false,
    logLevel: 'silent',
  });
  // react-dom/server (reached through the project helpers by the New project dialog's page imports) wants MessageChannel at load; a jsdom window has none.
  built = `if (typeof MessageChannel === 'undefined') globalThis.MessageChannel = class { constructor() { this.port1 = {}; this.port2 = { postMessage() {} }; } };\n${must(result.outputFiles[0], 'the bundle of the islands').text}`;
  return built;
}

module.exports = { r16IslandsScript };
