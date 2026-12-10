// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session window (session-window.js and, after its conversion, the
// TypeScript module) against its goldens: the window of ?sessionWindow=<id> and
// the other kinds of window, boot (a known session, one only main knows, none, a
// re-keyed id), the chrome (title, what it views, the pin), the replies held while
// a reattach replays, the kept re-keys and stale layouts, the starts relayed to the
// main window (focus, refusal, error, timeout), adopting a session main moved here,
// leaving, and the window closing with its last session. The goldens were written
// from the legacy script (phase A); once it is gone the module must give the same
// HTML, window.api calls, page calls, state and saved data.
// Scenarios: testing/golden/r19/session-window-scenarios.js.
const { test } = require('node:test');
const golden = require('../testing/golden');
const { SCENARIOS, GOLDENS, legacySessionWindow } = require('../testing/golden/r19/session-window-scenarios');

const skip = golden.missingDeps(['jsdom']) || false;

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`session window: ${name}`, { skip }, async () => {
    const out = await run(golden);
    // Written from the legacy script only; the module is compared, never written.
    if (legacySessionWindow()) golden.expectGolden(`session-window-${name}`, out, { dir: GOLDENS });
    else golden.matchGolden(`session-window-${name}`, out, { dir: GOLDENS });
  });
}
