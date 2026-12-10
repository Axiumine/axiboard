// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab's list (legacy sidebar.js with session-list.js and search-results.js; after their
// conversion, the TypeScript/React twin under views/sidebar/) against its goldens: folders, the flat
// list, worktrees, slug groups, "+ N older", searches, the session states, the stars, the order kept
// or resorted, every handler of a row and a header, rename, and the state a render carries. The
// goldens were written from the legacy scripts (phase A); once they are gone the React page must give
// the same HTML, window.api calls, stand-in calls, dialogs and saved choices. R21_SESSIONS_CONVERTED=1
// runs the converted code while the legacy file still exists (see testing/golden/r21/sessions-page.js).
// Scenarios: testing/golden/r21/sessions-scenarios.js.
const { test } = require('node:test');
const golden = require('../testing/golden');
const { SCENARIOS, GOLDENS, legacyProjectPage } = require('../testing/golden/r21/sessions-scenarios');

const skip = golden.missingDeps(['jsdom']) || false;

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`sessions list: ${name}`, { skip }, async () => {
    const out = await run(golden);
    // Written from the legacy scripts only; the converted page is compared, never written.
    if (legacyProjectPage()) golden.expectGolden(`sessions-${name}`, out, { dir: GOLDENS });
    else golden.matchGolden(`sessions-${name}`, out, { dir: GOLDENS });
  });
}
