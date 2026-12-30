// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The terminal modules (src/renderer/terminal, TypeScript) as a classic script,
// for the tests that ran the legacy terminal scripts (terminal-manager.js,
// terminal-gpu.js, terminal-zoom.js, terminal-themes.js) in a vm context or a
// jsdom window. Run in a context, it defines the exports named in `names` as
// globals of that context, as the classic scripts' top-level declarations
// were, then calls the install functions named in `install` (e.g.
// 'installTerminalGpu', or 'installTerminals' for all of index.html's). The
// modules import the app's state and the other areas' functions (R23c); in
// this bundle those modules are shims that read the page's globals by their
// names when called (testing/module-shims.js), so the context's globals (and
// stubs) are the ones they find, as when the modules read them by bare name.
const path = require('node:path');
const { buildWithShims } = require('./module-shims');

/** What the terminal modules import that the page's other scripts gave by name: shimmed in these test bundles. */
const SHIMMED = [
  'app/shell/state',
  'app/shell/core',
  'app/shell/activity',
  'app/shell/open-session',
  'app/shell/running',
  'app/nav/nav-back',
  'app/nav/note-screen',
  'terminal/platform',
  'views/grid/grid-view',
  'views/plans/controller',
  'ui/utils',
  'ui/context-menu',
  'views/files/file-panel',
  'views/session-window/session-window',
  'views/task-runner/task-runner',
  'views/tiles/tile-view',
  'views/project-page/routing',
  // R23g: the project helpers and the palette's and improver's functions, by the page's globals of their names.
  'views/projects/helpers-island',
  'views/commands/CommandPalette',
  'views/prompt-improver/PromptImproverMain',
];

const TERMINAL = path.resolve(__dirname, '../src/renderer/terminal');
const GLOBAL = '__axTerminalModules';

/** @type {string | null} */
let built = null;

/** The IIFE that sets `__axTerminalModules` to the modules' exports (built once). */
function modulesScript() {
  if (built) return built;
  built = buildWithShims(
    {
      stdin: {
        contents: [
          // The terminals are given what they call of the modules above them, the shims here, as the page gives it.
          "import { wireTerminal } from '../app/wire/terminal';",
          'wireTerminal();',
          "export * from './index';",
          "export * from './terminal-manager';",
          "export * from './terminal-zoom';",
          "export * from './terminal-gpu';",
          "export * from './terminal-themes';",
          // R23g: the publishers of the modules' page globals (testing/page-names/terminal), each under its module's install name.
          "export * as __axPageNamesZoom from '../../../testing/page-names/terminal/terminal-zoom';",
          "export * as __axPageNamesThemes from '../../../testing/page-names/terminal/terminal-themes';",
          "export * as __axPageNamesGpu from '../../../testing/page-names/terminal/terminal-gpu';",
          "export * as __axPageNamesManager from '../../../testing/page-names/terminal/terminal-manager';",
          "export * as __axPageNamesIndex from '../../../testing/page-names/terminal/index';",
        ].join('\n'),
        resolveDir: TERMINAL,
        loader: 'ts',
        sourcefile: 'terminal-classic.ts',
      },
      bundle: true,
      format: 'iife',
      globalName: GLOBAL,
      platform: 'browser',
      target: 'es2022',
      // The find bar (terminal-find.tsx) is React.
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"' },
      logLevel: 'silent',
    },
    SHIMMED,
  );
  return built;
}

/**
 * The classic script.
 * @param {{ names?: string[], install?: string[] }} [opts]
 * @returns {string}
 */
function terminalScript({ names = [], install = [] } = {}) {
  return `${modulesScript()}
;(() => {
  const modules = ${GLOBAL};
  for (const name of ${JSON.stringify(names)}) {
    if (!(name in modules)) throw new Error('terminal-classic: no export ' + name);
    globalThis[name] = modules[name];
  }
  // R23g: a module's page globals come from its publisher in testing/page-names (README.md there), on the world's window.
  const publishers = Object.keys(modules).filter(key => key.startsWith('__axPageNames')).map(key => modules[key]);
  for (const name of ${JSON.stringify(install)}) {
    if (typeof modules[name] === 'function') modules[name]();
    publishers.find(names => typeof names[name] === 'function')?.[name]();
  }
})();
`;
}

/**
 * The same script, built in a child Node process: for vitest's jsdom
 * environment, where esbuild cannot run (its TextEncoder is jsdom's).
 * @param {{ names?: string[], install?: string[] }} [opts]
 * @returns {string}
 */
function terminalScriptViaNode(opts = {}) {
  const { execFileSync } = require('node:child_process');
  return execFileSync(process.execPath, [__filename, JSON.stringify(opts)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

module.exports = { terminalScript, terminalScriptViaNode };

// node testing/terminal-classic.js '{"install":["installTerminals"]}' prints the script.
if (require.main === module) process.stdout.write(terminalScript(JSON.parse(process.argv[2] || '{}')));
