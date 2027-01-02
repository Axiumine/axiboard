// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// R23g: the renderer imports xterm and its add-ons as packages (the page used to read them as the vendor scripts'
// globals: Terminal, FitAddon.FitAddon...). The test pages still give their own xterm (a fake that logs, as
// `window.Terminal` and the add-on namespaces `window.FitAddon`...), so in the test bundles each of those imports is
// a stand-in (testing/xterm/*.js) that makes the page's global of its name when it is used (`new Terminal(...)`,
// `new FitAddon()`), as the bare name was read. The real page bundles the packages (tabs.ts and the terminal
// modules import them).
//
// The generative UI's library is left out here too (testing/open-ui/none.js). The app loads it as a chunk of its own, the
// first time something is drawn with it; these bundles have no chunks, so it was more than half of each page, in every
// window a test opens, and under V8's coverage a window stays in memory until the process ends: five of them filled
// Node's heap on a runner with 8 GB.
const path = require('node:path');

/** The packages and the stand-in module of each. */
const STAND_INS = {
  '@xterm/xterm': 'xterm.js',
  '@xterm/addon-fit': 'addon-fit.js',
  '@xterm/addon-web-links': 'addon-web-links.js',
  '@xterm/addon-search': 'addon-search.js',
  '@xterm/addon-unicode-graphemes': 'addon-unicode-graphemes.js',
  '@xterm/addon-webgl': 'addon-webgl.js',
};
const OPEN_UI = ['@openuidev/react-lang', '@openuidev/react-ui', '@openuidev/react-ui/genui-lib'];

/**
 * esbuild's `alias` option for the builders that cannot take a plugin (buildSync): each package is its stand-in.
 * @returns {Record<string, string>}
 */
function xtermAliases() {
  const openUi = path.join(__dirname, 'open-ui', 'none.js');
  return Object.fromEntries([...Object.entries(STAND_INS).map(([name, file]) => [name, path.join(__dirname, 'xterm', file)]), ...OPEN_UI.map((name) => [name, openUi])]);
}

/** The esbuild plugin (for the builders that take one): the same stand-ins. */
function xtermGlobalsPlugin() {
  const aliases = xtermAliases();
  return {
    name: 'xterm-globals',
    /** @param {import('esbuild').PluginBuild} build */
    setup(build) {
      build.onResolve({ filter: /^@(?:xterm|openuidev)\// }, (args) => {
        const to = aliases[args.path];
        return to === undefined ? undefined : { path: to };
      });
    },
  };
}

module.exports = { xtermGlobalsPlugin, xtermAliases };
