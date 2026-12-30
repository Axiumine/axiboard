// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy sidebar menus (src/renderer/legacy/projects-view.js, "Menus") into
// testing/golden/r20a/__goldens__/menus-*.json. Written when missing or with UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r20a/menus.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { SCENARIOS } from './menus.fixtures';
import { captureScenario, legacySkip } from './list-capture-driver';
import { captureTest } from '../capture';

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  captureTest(`menus legacy golden: ${name}`, { skip: legacySkip() }, async () => {
    await captureScenario(name, scenario, 'menus');
  });
}
