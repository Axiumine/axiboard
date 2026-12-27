// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The viewer modules (src/renderer/views/viewer, TypeScript and React) as a
// classic script, for the tests that ran the legacy viewer scripts
// (viewer-panel.js, viewer-toolbar.js, editor-tabs.js, json-reader.js,
// file-actions.js) in a vm context or a jsdom window. Run in a context, it
// defines the exports named in `names` as globals of that context, as the
// classic scripts' top-level declarations were, the ones in `windowNames` as
// properties of the context's `window` (the scripts' `window.X = X` lines), then
// calls the install functions named in `install`. The modules read the page's
// globals (window, document, localStorage, ViewerPanel, createZoomWheelListener…)
// by their bare names when called, so the context's globals (and stubs) are
// the ones they find.
const fs = require('node:fs');
const path = require('node:path');

const VIEWER = path.resolve(__dirname, '../src/renderer/views/viewer');
const MODULES = ['json-reader', 'file-actions', 'editor-tabs', 'viewer-toolbar', 'viewer-panel', 'file-window', 'install', 'page-hooks'];
// R23e: the viewers import what they used to read by bare name. In these contexts the page's globals
// (a test's stubs, or what another classic script published) are still what they reach: the imports of
// these modules resolve to stand-ins that call/read the global of the same name when there is one
// (testing/forward-globals.js), and viewerPageHooks (what only index.html provides) reads them too.
const FORWARD_MORE = ['ui/icons', 'ui/prompt-dialog', 'ui/scrolling-tabs', 'terminal/terminal-zoom', '../../shared/src/file-icons'];
const FORWARD_VALUES = { 'ui/icons': ['ICONS', 'PICONS'], '../../shared/src/file-icons': ['fileIconHtml'] };
const HOOKS = ['applyProjectFileAction', 'applyBrowserFileAction', 'canManageBrowserEntry', 'projectTreeReveal', 'gitChangesConfirm', 'flushViewerDrafts'];
const GLOBAL = '__axViewerModules';

/** @type {string | null} */
let built = null;

/** The IIFE that sets `__axViewerModules` to the modules' exports (built once). */
function modulesScript() {
  if (built) return built;
  const present = MODULES.filter((name) => ['.ts', '.tsx'].some((ext) => fs.existsSync(path.join(VIEWER, name + ext))));
  const { buildClassic, FORWARDED } = require('./forward-globals');
  built = buildClassic({
    // R23g: and the publishers of the modules' page globals (testing/page-names), each module's under its own namespace.
    contents:
      [
        ...present.map((name) => `export * from './${name}';`),
        ...present
          .map((name, i) => [i, require('./page-names').mirrorOf(`views/viewer/${name}`)])
          .filter(([, mirror]) => mirror)
          .map(
            ([i, mirror]) =>
              `export * as __axPageNames${i} from ${JSON.stringify(
                path
                  .relative(VIEWER, /** @type {string} */ (mirror))
                  .split(path.sep)
                  .join('/'),
              )};`,
          ),
      ].join('\n') || 'export {};',
    resolveDir: VIEWER,
    globalName: GLOBAL,
    define: { 'process.env.NODE_ENV': '"production"' },
    tsconfig: path.resolve(__dirname, '../tsconfig.renderer.json'),
    forwarded: [...FORWARDED, ...FORWARD_MORE],
    values: FORWARD_VALUES,
    optional: { 'ui/scrolling-tabs': ['bindScrollingTabs'] }, // editor-tabs.js called it only when the page had it
  });
  return built;
}

/**
 * The classic script.
 * @param {{ names?: string[], windowNames?: string[], install?: string[] }} [opts]
 * @returns {string}
 */
function viewerScript({ names = [], windowNames = [], install = [] } = {}) {
  return `${modulesScript()}
;(() => {
  const modules = ${GLOBAL};
  const need = (name) => { if (!(name in modules)) throw new Error('viewer-classic: no export ' + name); return modules[name]; };
  // What only index.html provides: the page's global when it has one (the old bare-name guards).
  if ('viewerPageHooks' in modules) for (const name of ${JSON.stringify(HOOKS)}) {
    Object.defineProperty(modules.viewerPageHooks, name, { configurable: true, enumerable: true, get: () => (typeof globalThis[name] === 'function' ? globalThis[name] : undefined), set: () => {} });
  }
  for (const name of ${JSON.stringify(names)}) globalThis[name] = need(name);
  for (const name of ${JSON.stringify(windowNames)}) window[name] = need(name);
  // R23g: a module's page globals come from its publisher in testing/page-names (README.md there).
  const publishers = Object.keys(modules).filter(key => key.startsWith('__axPageNames')).map(key => modules[key]);
  for (const name of ${JSON.stringify(install)}) {
    if (typeof modules[name] === 'function') modules[name]();
    publishers.find(names => typeof names[name] === 'function')?.[name](typeof window !== 'undefined' ? window : globalThis);
  }
})();
`;
}

/**
 * The same script, built in a child Node process: for vitest's jsdom
 * environment, where esbuild cannot run (its TextEncoder is jsdom's).
 * @param {{ names?: string[], windowNames?: string[], install?: string[] }} [opts]
 * @returns {string}
 */
function viewerScriptViaNode(opts = {}) {
  const { execFileSync } = require('node:child_process');
  return execFileSync(process.execPath, [__filename, JSON.stringify(opts)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

module.exports = { viewerScript, viewerScriptViaNode };

// node testing/viewer-classic.js '{"install":["installViewer"]}' prints the script.
if (require.main === module) process.stdout.write(viewerScript(JSON.parse(process.argv[2] || '{}')));
