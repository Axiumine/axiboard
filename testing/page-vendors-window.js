// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// R23g part c: the editor, marked, DOMPurify and the main window's project switch are no page globals any more:
// the modules ask the registry of src/renderer/app/page-vendors.ts. A test world still gives them as names on
// its window (a stub createCodeEditor, a fake DOMPurify, no marked at all...), so in the test bundles the
// registry reads the world's window at each call (bindPageVendors): a stub on the window is what the modules
// find, and a name the world leaves out is absent from the page, as the globals were. The component tests do the
// same in src/renderer/test-setup.ts.
const fs = require('node:fs');
const path = require('node:path');

/** The esbuild plugin: the registry's text followed by the call that binds it to the world's window. */
function pageVendorsWindowPlugin() {
  return {
    name: 'page-vendors-window',
    /** @param {import('esbuild').PluginBuild} build */
    setup(build) {
      build.onLoad({ filter: /[\\/]src[\\/]renderer[\\/]app[\\/]page-vendors\.ts$/ }, (args) => ({
        contents: `${fs.readFileSync(args.path, 'utf8')}\nbindPageVendors(() => (typeof window !== 'undefined' ? window : globalThis));\n`,
        loader: 'ts',
        resolveDir: path.dirname(args.path),
      }));
    },
  };
}

/**
 * The same binding as source lines, for the builders that cannot run a plugin (esbuild's buildSync): added to the
 * bundle's entry, whose import of the registry is the registry the bundle's modules share.
 */
const bindSource = () => [
  `import { bindPageVendors as axBindPageVendors } from ${JSON.stringify(path.resolve(__dirname, '../src/renderer/app/page-vendors.ts'))};`,
  "axBindPageVendors(() => (typeof window !== 'undefined' ? window : globalThis));",
  '',
].join('\n');

module.exports = { pageVendorsWindowPlugin, bindSource };
