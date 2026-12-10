// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keyboard golden (R22b): what every keyboard shortcut of the main page does today, in the main
// window and in the detached sidebar window, with a dialog open and closed, and which order Escape
// closes things in: the navigation keys and the Session Overview's (Cmd+Shift+G, Cmd+Shift+[ ],
// Cmd+Arrows), the shortcuts only the main window hears (the Commands palette, Improve prompt, Save,
// the transcript's find), a prompt dialog and a React dialog over those keys, the overview's own keys
// and the Escape order of a maximized card, a menu and a dialog. It records the CURRENT behaviour:
// a later change of how the page takes its keys (one keymap in place of the global keydown in
// app/shell/tabs.ts, no more patching of listeners by views/sidebar/two-windows.ts) must give the same
// goldens, or change them on purpose. The goldens are written on the first run (UPDATE_GOLDENS=1
// rewrites them) and compared after that.
// Page: testing/golden/r22a/app-page.js (opts.sidebarWindow gives it a second jsdom window for the
// detached sidebar). Scenarios: testing/golden/r22b/keyboard-scenarios.js.
process.env.TZ = 'UTC';
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const golden = require('../testing/golden');
const { SCENARIOS } = require('../testing/golden/r22b/keyboard-scenarios');

const skip = golden.missingDeps(['jsdom']) || false;
const GOLDENS = path.join(__dirname, '..', 'testing', 'golden', 'r22b', '__goldens__');
// The same variant rule as the app shell golden: 'legacy' while src/renderer/legacy/app.js exists.
const variant = fs.existsSync(path.join(__dirname, '..', 'src', 'renderer', 'legacy', 'app.js')) ? 'legacy' : 'converted';

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`keyboard: ${name}`, { skip }, async () => {
    const out = await run(golden, variant);
    golden.expectGolden(`keyboard-${name}`, out, { dir: GOLDENS });
  });
}
