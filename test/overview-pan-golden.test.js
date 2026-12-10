// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's hand tool (session-overview-pan.js and, after its
// conversion, the TypeScript module) against its goldens: the button and the
// shield, pointer drags (the carousel, the cards area, past the edge, clamped),
// the wheel, the double click, a maximized card, page and layout changes, and
// unmounting. The goldens were written from the legacy script (phase A); once it
// is gone the module must give the same HTML, window.api calls, page calls and
// state. Scenarios: testing/golden/r18b/pan-scenarios.js.
const { test } = require('node:test');
const golden = require('../testing/golden');
const { SCENARIOS, GOLDENS, legacyPan } = require('../testing/golden/r18b/pan-scenarios');

const skip = golden.missingDeps(['jsdom']) || false;

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`overview pan: ${name}`, { skip }, async () => {
    const out = await run(golden);
    // Written from the legacy script only; the TypeScript module is compared, never written.
    if (legacyPan()) golden.expectGolden(`pan-${name}`, out, { dir: GOLDENS });
    else golden.matchGolden(`pan-${name}`, out, { dir: GOLDENS });
  });
}
