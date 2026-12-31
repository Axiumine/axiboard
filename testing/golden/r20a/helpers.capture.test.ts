// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy Projects view helpers (src/renderer/legacy/projects-view.js, from the top of
// the file to the sidebar's project list) into testing/golden/r20a/__goldens__/helpers-*.json:
// per scenario, the return values, the DOM they build, the window.api calls, what they asked of
// the other scripts, storage and dialogs. Written when missing or with UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r20a/helpers.capture.test.ts
/// <reference types="node" />
process.env.TZ = 'UTC';

import { SCENARIOS } from './helpers.fixtures';
import { expectGolden, hasHelpersBlock, missingDeps, runLegacy } from './legacy-driver';
import { captureTest } from '../capture';

// Without the helpers in projects-view.js (removed by R20a phase B) there is nothing to capture: the goldens stay as committed.
const skip = missingDeps() || !hasHelpersBlock();

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  captureTest(`project helpers legacy golden: ${name}`, { skip }, async () => {
    expectGolden(`helpers-${name}`, await runLegacy(scenario, 'helpers'));
  });
}
