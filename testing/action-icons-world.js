// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// R23g: ui/icons.ts draws the three action icons with shared/src/action-icons, and has no window read. A test
// world is a page of its own: before R23g its ICONS had them only when the world had loaded action-icons.js
// (window.ActionIcons), and were empty otherwise (several goldens of the project page record that). In the test bundles
// the icons module takes the world's choice through its seam (useActionIconSource), which this plugin appends: the
// action icons are the world's window.ActionIcons when it has one, and empty when it has none.
const fs = require('node:fs');
const path = require('node:path');

const SEAM = `
;(function () {
  const world = globalThis;
  useActionIconSource((name, size) => (world.ActionIcons ? world.ActionIcons.actionIconSvg(name, size) : ''));
})();
`;

/** The esbuild plugin (for the builders that take one). */
function actionIconsWorldPlugin() {
  return {
    name: 'action-icons-world',
    /** @param {import('esbuild').PluginBuild} build */
    setup(build) {
      build.onLoad({ filter: /[\\/]src[\\/]renderer[\\/]ui[\\/]icons\.ts$/ }, (args) => ({
        contents: fs.readFileSync(args.path, 'utf8') + SEAM,
        loader: 'ts',
        resolveDir: path.dirname(args.path),
      }));
    },
  };
}

module.exports = { actionIconsWorldPlugin, SEAM };
