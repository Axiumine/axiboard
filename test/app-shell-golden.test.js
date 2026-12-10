// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main page's app shell (legacy app.js, later the TypeScript modules that
// replace it) against its goldens: boot in every window mode (main, project,
// note, compare, git file, session), restoring the active session and the
// persisted terminals, opening, showing, stopping and dismissing sessions, the
// re-keys of onSessionDetected and onSessionForked, onProcessExited, activity
// and unread marks, the sidebar's tabs, search, archive toggle, list combos,
// toggle and resize, the keyboard shortcuts, onProjectsChanged, the status bar
// (counts, resources, updater, quota gauge) and the timers (polling, time-ago).
// The goldens were written from the legacy page (phase A: legacy/app.js plus
// every classic script of index.html and the islands bundle); once app.js is
// gone the converted page must give the same HTML, window.api calls, terminal
// log, dialogs, storage and state, step for step.
// Page: testing/golden/r22a/app-page.js. Scenarios: testing/golden/r22a/scenarios.js.
process.env.TZ = 'UTC';
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const golden = require('../testing/golden');
const { SCENARIOS } = require('../testing/golden/r22a/scenarios');
require('../testing/golden/r22a/scenarios-ui'); // adds the sidebar, search, status bar and timer scenarios

const skip = golden.missingDeps(['jsdom']) || false;
const GOLDENS = path.join(__dirname, '..', 'testing', 'golden', 'r22a', '__goldens__');
// 'legacy' while src/renderer/legacy/app.js exists (goldens are written from it); since R22a deleted it, the
// converted page (the app shell in the islands bundle) is only compared with them.
const variant = fs.existsSync(path.join(__dirname, '..', 'src', 'renderer', 'legacy', 'app.js')) ? 'legacy' : 'converted';

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`app shell: ${name}`, { skip }, async () => {
    const out = await run(golden, variant);
    if (variant === 'legacy') golden.expectGolden(`app-shell-${name}`, out, { dir: GOLDENS });
    else golden.matchGolden(`app-shell-${name}`, out, { dir: GOLDENS });
  });
}
