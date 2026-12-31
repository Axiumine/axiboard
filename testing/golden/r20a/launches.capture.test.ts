// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy session-launches.js (who launched whom: the index, chips, menu items,
// "Squad messages", the groups of "Launched by") into testing/golden/r20a/__goldens__/launches-*.json.
// Written when missing or with UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r20a/launches.capture.test.ts
/// <reference types="node" />
process.env.TZ = 'UTC';

import { SCENARIOS } from './launches.fixtures';
import { expectGolden, hasLaunchesScript, missingDeps, runLegacy } from './legacy-driver';
import { captureTest } from '../capture';

// Without session-launches.js (removed by R20a phase B) there is nothing to capture: the goldens stay as committed.
const skip = missingDeps() || !hasLaunchesScript();

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  captureTest(`session launches legacy golden: ${name}`, { skip }, async () => {
    expectGolden(`launches-${name}`, await runLegacy(scenario, 'launches'));
  });
}
