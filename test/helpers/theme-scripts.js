// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The theme of the pages' head, run in a jsdom window as a page runs it:
// theme-boot.js (src/renderer/theme/boot.ts), built in memory.
const { themeBootSource } = require('../../testing/theme-boot');

/** Run the head's theme script in `window` (a jsdom window with runScripts). */
function loadThemeScripts(window) {
  window.eval(themeBootSource());
}

module.exports = { loadThemeScripts, themeBootSource };
