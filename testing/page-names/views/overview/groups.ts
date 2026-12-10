// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/overview/groups.ts (every name the classic session-overview-groups.js declared), for the tests that drive a page by
// them (testing/page-names/README.md). defineOverviewGroupsGlobals defines them on any global object (a test's vm context
// without a window), the functions the calls between them go through as accessors over that table.
import { overviewGroupsPage } from '../../../../src/renderer/views/overview/groups';
import { defineOwnFunctions, pageWindow, publishValues } from '../../publish';
import type { Target } from '../../publish';

export function defineOverviewGroupsGlobals(target: Target): void {
  defineOwnFunctions(target, overviewGroupsPage.calls);
  Object.assign(target, overviewGroupsPage.constants);
}

export function installOverviewGroups(target: Target = pageWindow()): void {
  publishValues(target, { ...overviewGroupsPage.functions, ...overviewGroupsPage.constants });
}
