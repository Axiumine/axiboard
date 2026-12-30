// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The project Files tab (src/renderer/views/project-files/files-tab.ts) as a
// classic script, for the tests that ran project-files-view.js in a vm
// context. Run in a context, it defines the exports named in `names` as
// globals of that context, as the classic script's top-level declarations
// were; `filesClipboard`, which was a `let`, is an accessor. The module imports
// what the page's globals gave it, and calls them through filesEnv, which
// pointFilesEnvAt (files-tab-world.ts) points at the context's globals
// (PICONS, selectedProject...); `window` and `localStorage` are the context's.
const path = require('node:path');
const { must } = require('./must.ts');

const VIEW = path.resolve(__dirname, '../src/renderer/views/project-files');
const GLOBAL = '__axProjectFilesTab';

/** @type {string | null} */
let built = null;

/** The IIFE that sets `__axProjectFilesTab` to the module's exports (built once). */
function moduleScript() {
  if (built) return built;
  const result = require('./wire-classic').buildWiredSync({
    stdin: {
      contents: "export * from './files-tab'; export { pointFilesEnvAt } from './files-tab-world';\n" + require('./page-vendors-window').bindSource(),
      resolveDir: VIEW,
      loader: 'ts',
      sourcefile: 'project-files-classic.ts',
    },
    absWorkingDir: path.resolve(__dirname, '..'),
    // R23g: the xterm packages are stand-ins over the page's globals (testing/xterm-globals.js).
    alias: require('./xterm-globals').xtermAliases(),
    bundle: true,
    format: 'iife',
    globalName: GLOBAL,
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    tsconfig: path.resolve(__dirname, '../tsconfig.renderer.json'),
    define: { 'process.env.NODE_ENV': '"production"' },
    write: false,
    logLevel: 'silent',
  });
  built = must(result.outputFiles[0], 'the bundle of the Files tab').text;
  return built;
}

/**
 * The classic script.
 * @param {{ names?: string[] }} [opts]
 * @returns {string}
 */
function projectFilesScript({ names = [] } = {}) {
  // react-dom/server (the headers are React) wants these at load; a bare vm context has neither, and only streams use them.
  return `if (typeof MessageChannel === 'undefined') globalThis.MessageChannel = class { constructor() { this.port1 = {}; this.port2 = { postMessage() {} }; } };
if (typeof TextEncoder === 'undefined') globalThis.TextEncoder = class { encode(text) { return Uint8Array.from(unescape(encodeURIComponent(String(text))), (c) => c.charCodeAt(0)); } };
${moduleScript()}
;(() => {
  const modules = ${GLOBAL};
  const need = (name) => { if (!(name in modules)) throw new Error('project-files-classic: no export ' + name); return modules[name]; };
  // R23e: the tab imports what it called by bare name; the context's stand-ins are what it calls.
  // (An indirect eval finds a lexical const of the context's scripts, as the bare name did.)
  modules.pointFilesEnvAt((name) => { try { return (0, eval)(name); } catch { return undefined; } });
  for (const name of ${JSON.stringify(names)}) globalThis[name] = need(name);
  Object.defineProperty(globalThis, 'filesClipboard', { configurable: true, get: modules.getFilesClipboard, set: modules.setFilesClipboard });
  // The listener the classic script added at load (the project window follows the main window's view).
  modules.bindProjectWindowStorage();
})();
`;
}

module.exports = { projectFilesScript };
