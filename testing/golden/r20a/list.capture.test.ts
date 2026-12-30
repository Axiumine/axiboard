// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy sidebar project list (src/renderer/legacy/projects-view.js, "Sidebar: the
// project list", the sessions drawer and the "No project" list) into
// testing/golden/r20a/__goldens__/list-*.json: per scenario, the list's normalized HTML after each
// step, the window.api calls, what the section asked of the other scripts, alerts and the values
// the scenario read. Written when missing or with UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r20a/list.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { SCENARIOS } from './list.fixtures';
import { captureScenario, legacySkip } from './list-capture-driver';
import { captureTest } from '../capture';

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  captureTest(`project list legacy golden: ${name}`, { skip: legacySkip() }, async () => {
    await captureScenario(name, scenario, 'list');
  });
}
