// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The rewrite of the sidebar's window (R21: bridge, undock, files-drop, tips) on the golden page
// (window-page.js). `loadConverted(win)` installs it on the page's window in the place of the four
// legacy scripts (sidebar-bridge.js, files-drop.js, sidebar-tips.js, sidebar-undock.js), after the
// stand-ins and the real icons.js / utils.js: views/sidebar/two-windows.ts's sidebarBridge, then
// what views/sidebar/install.ts starts at DOMContentLoaded (the drop zone, the tooltips, the undock
// controls), and window.__pageWindows (views/sidebar/page-lookups.ts, ui/overlay-target.ts, views/sidebar/reveal.ts:
// what the page's modules reach the sidebar's window with since R21b part 2; the openers' stand-ins are published
// with withReveal, as their modules publish them). The drop zone is React now: the static #sidebar-drop-overlay left index.html, so the
// page's copy of it goes first. Built in a child process (esbuild), once.
const path = require('node:path');

const VIEWS = path.resolve(__dirname, '../../../src/renderer/views');

/** The sidebar window's parts, as the page installs them. */
const CONTENTS = [
      "import { installTwoWindows } from './sidebar/two-windows';",
      "import { startSidebarWindowParts } from './sidebar/install';",
      "import * as lookups from './sidebar/page-lookups';",
      "import * as overlays from '../ui/overlay-target';",
      "import { OPENERS, withReveal } from './sidebar/reveal';",
      // What the page's modules use to reach the sidebar's window (R21b part 2), for the scenarios.
      "window.__pageWindows = { ...lookups, ...overlays, OPENERS, withReveal };",
      // The openers' stand-ins, published as their modules publish them: with the sidebar's reveal.
      "for (const name of Object.keys(OPENERS)) if (typeof window[name] === 'function') window[name] = withReveal(name, window[name]);",
      // R23g: PROJECT_WINDOW and SESSION_WINDOW the world set are the window mode the modules ask (testing/page-names/app/shell/window-mode.ts).
      "import { publishWindowMode } from '../../../testing/page-names/app/shell/window-mode';",
      "publishWindowMode(window);",
      "installTwoWindows(window);",
      "startSidebarWindowParts();",
    ].join('\n');

/** @type {string | null} */
let built = null;

function windowScript() {
  // R23: the page modules the parts import reach the page's globals in these tests, as the bare
  // names did (testing/forward-globals.js); a child process builds it (esbuild cannot run in jsdom).
  if (!built) {
    built = require('../../forward-globals').buildClassic({ contents: CONTENTS, resolveDir: VIEWS, define: { 'process.env.NODE_ENV': '"development"' } });
  }
  return built;
}

/** @param {{ document: Document, eval(code: unknown): unknown }} win  the page's window */
function loadConverted(win) {
  win.document.getElementById('sidebar-drop-overlay')?.remove();
  win.eval(windowScript());
}

module.exports = { loadConverted, windowScript };
