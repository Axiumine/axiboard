// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy sidebar drawers (src/renderer/legacy/projects-view.js, the project's sessions
// drawer, the No project drawer and "Session lists") into testing/golden/r20a/__goldens__/drawers-*.json.
// Written when missing or with UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r20a/drawers.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { SCENARIOS } from './drawers.fixtures';
import { captureScenario, legacySkip } from './list-capture-driver';
import { captureTest } from '../capture';

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  captureTest(`drawers legacy golden: ${name}`, { skip: legacySkip() }, async () => {
    await captureScenario(name, scenario, 'drawers');
  });
}
