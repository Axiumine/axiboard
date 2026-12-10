// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plans tab's installation (R15), run by islands/index.tsx in place of plans-memory-view.js: the tab's controls
// start (saved choices, listeners once the body is parsed). (The names that script declared, as page globals, are the
// tests': testing/page-names/views/plans/install.ts.) plans-list.js had no other user.
import { initPlans } from './controller';

/** Start the Plans tab's controls. */
export function installPlans(): void {
  initPlans();
}
