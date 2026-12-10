// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/overview/pan.ts (every name the classic session-overview-pan.js declared), for the tests that drive a page by
// them (testing/page-names/README.md). defineOverviewPanGlobals defines them on any global object (a test's vm context
// without a window), the functions the calls between them go through as accessors over that table.
import { overviewPanPage } from '../../../../src/renderer/views/overview/pan';
import { defineOwnFunctions, pageWindow, publishValues } from '../../publish';
import type { Target } from '../../publish';

export function defineOverviewPanGlobals(target: Target): void {
  defineOwnFunctions(target, overviewPanPage.calls);
  Object.assign(target, overviewPanPage.constants);
}

export function installOverviewPan(target: Target = pageWindow()): void {
  publishValues(target, { ...overviewPanPage.functions, ...overviewPanPage.constants });
}
