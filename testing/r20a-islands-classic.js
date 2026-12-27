// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// R20a's island (the Projects view's state and helpers: projectsUi, PICONS, the project tree
// helpers, buildSessionRow, the status dots and the session launch helpers, from legacy
// projects-view.js and session-launches.js) as one classic script, for the tests that load a
// legacy page whole without its islands bundle (golden.loadLegacy over index.html): run before
// the page's scripts, it publishes their globals as islands-index.js does on the real page.
// R23e: the bundle's page environments (views/projects/env.ts, list-page-env.ts, project-flows/flows-env.ts) are
// made of imports; here each name is pointed back at window, where these tests' stand-ins and the other
// bundles' facades are (the same lookups the pages did by bare name).
// The same bundle carries R20b's installProjectPage, with the Overview's grid, not run: r20bIslandsScript() runs it from here
// (globalThis.__installProjectPageShared, not enumerable), so the project page's track cards render the
// list's <SessionRow> with the one React and list-env this script installed (as islands-index.js
// does with its one bundle on the real page).
// Built in a child process: esbuild cannot run inside vitest's jsdom environment.
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const VIEWS = path.resolve(__dirname, '../src/renderer/views');

/** The bundle's entry: the Projects view's islands, and the project page's install (carried, run by r20bIslandsScript). */
const ISLANDS_ENTRY =
  "import { publishOpenRawTerminalSession } from '../../../testing/page-names/views/dialogs/session-launch';\nimport { installProjectHelpers } from './projects/helpers-island';\nimport { installProjectList } from './projects/list-island';\nimport { installProjectPage } from './project-page/install';\nimport { installOverviewGrid } from './overview/grid-island';\nimport { installProjectPage as publishProjectPage } from '../../../testing/page-names/views/project-page/install';\nimport { pageHelpersEnv } from './projects/env';\nimport { pageListEnv } from './projects/list-page-env';\nimport { pageFlowsEnv } from './project-flows/flows-env';\n// What the page's environments read from the modules that define it, these pages' tests stub on window: point each name at window.\nconst own = new Set(['SessionRow', 'ArchivedSection']);\nfor (const env of [pageHelpersEnv, pageListEnv, pageFlowsEnv]) {\n  for (const name of Object.keys(env)) {\n    if (own.has(name)) continue;\n    Object.defineProperty(env, name, { get: () => (window as unknown as Record<string, unknown>)[name], configurable: true, enumerable: true });\n  }\n}\n// The page global openRawTerminalSession is an accessor over the chain the project window wraps (installDialogs does it on the real page); the stand-in a test page already put there stays the chain's current function.\nconst rawStub = (window as unknown as Record<string, unknown>).openRawTerminalSession;\npublishOpenRawTerminalSession();\nif (typeof rawStub === 'function') (window as unknown as Record<string, unknown>).openRawTerminalSession = rawStub;\ninstallProjectHelpers();\ninstallProjectList();\nObject.defineProperty(globalThis, '__installProjectPageShared', { value: () => { installProjectPage(); installOverviewGrid(); publishProjectPage(window as unknown as Record<string, unknown>); }, configurable: true });\n";
// R23g: followed by the publishers of the installs' page globals (testing/page-names).
const ISLANDS_SOURCE = require('./page-names').withPublishers(ISLANDS_ENTRY, VIEWS);

/** @type {string | null} */
let built = null;

const BUILD = `
const { buildSync } = require('esbuild');
const result = buildSync({
  stdin: {
    contents: ${JSON.stringify(ISLANDS_SOURCE)},
    resolveDir: ${JSON.stringify(VIEWS)},
    loader: 'ts',
    sourcefile: 'r20a-islands-classic.ts',
  },
  // R23g: the xterm packages are stand-ins over the page's globals (testing/xterm-globals.js).
  alias: require(${JSON.stringify(path.join(__dirname, 'xterm-globals.js'))}).xtermAliases(),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"' },
  write: false,
  logLevel: 'silent',
});
process.stdout.write(result.outputFiles[0].text);
`;

/** Runs a build script in a child process; its stdout is the script. @param {string} script */
function build(script) {
  const env = { ...process.env };
  delete env.NODE_OPTIONS; // plain node: esbuild needs nothing else
  const run = spawnSync(process.execPath, ['-e', script], { cwd: path.resolve(__dirname, '..'), env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`r20a-islands-classic: cannot build the Projects helpers: ${run.stderr}`);
  return run.stdout;
}

/** The IIFE that installs the helpers' facades (built once). */
function r20aIslandsScript() {
  // react-dom/server (a module the list's page environment reaches) wants this at load; a jsdom window has none.
  // R23e: through forward-globals: the page modules reach the page's globals, and the project page's boundaries (views/project-page shell-page,
  // tabs-page, shell-calls, tabs-calls) are the doubles that look the page's functions up on window, as these tests' stubs expect.
  if (!built)
    built = `if (typeof MessageChannel === 'undefined') globalThis.MessageChannel = class { constructor() { this.port1 = {}; this.port2 = { postMessage() {} }; } };\n${require('./forward-globals').buildClassic({ contents: ISLANDS_SOURCE, resolveDir: VIEWS, define: { 'process.env.NODE_ENV': '"development"' } })}`;
  return built;
}

/** @type {Map<string, string>} */
const some = new Map();

/**
 * An IIFE that puts only some of the Projects view's globals on window (PICONS, pathBasename, isPathInside):
 * for a page whose test supplies the others itself and must not have them replaced.
 * @param {Array<'PICONS' | 'pathBasename' | 'isPathInside'>} names
 */
function r20aGlobalsScript(names) {
  const key = names.join(',');
  if (!some.has(key)) {
    some.set(
      key,
      build(
        BUILD.replace(
          /contents: ".*",\n/,
          `contents: "import { PICONS } from '../ui/icons';\\nimport { pathBasename, isPathInside } from './projects/helpers';\\nconst all = { PICONS, pathBasename, isPathInside };\\nfor (const name of ${JSON.stringify(names).replace(/"/g, "'")}) (window as unknown as Record<string, unknown>)[name] = all[name as keyof typeof all];\\n",\n`,
        ),
      ),
    );
  }
  return /** @type {string} */ (some.get(key));
}

module.exports = { r20aIslandsScript, r20aGlobalsScript };
