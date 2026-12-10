// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/overview/closed.ts (every name the classic session-overview-closed.js declared), for the tests that drive a page by
// them (testing/page-names/README.md). defineOverviewClosedGlobals defines them on any global object (a test's vm context
// without a window), the functions the calls between them go through as accessors over that table.
import { overviewClosedPage } from '../../../../src/renderer/views/overview/closed';
import { defineOwnFunctions, pageWindow, publishValues } from '../../publish';
import type { Target } from '../../publish';

export function defineOverviewClosedGlobals(target: Target): void {
  defineOwnFunctions(target, overviewClosedPage.calls);
  Object.assign(target, overviewClosedPage.constants);
}

export function installOverviewClosed(target: Target = pageWindow()): void {
  publishValues(target, { ...overviewClosedPage.functions, ...overviewClosedPage.constants });
}
