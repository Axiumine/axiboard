// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy order dragging (src/renderer/legacy/projects-view.js, "Order by dragging")
// into testing/golden/r20a/__goldens__/order-*.json. Written when missing or with UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r20a/order.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { SCENARIOS } from './order.fixtures';
import { captureScenario, legacySkip } from './list-capture-driver';
import { captureTest } from '../capture';

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  captureTest(`order dragging legacy golden: ${name}`, { skip: legacySkip() }, async () => {
    await captureScenario(name, scenario, 'order');
  });
}
