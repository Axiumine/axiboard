// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/overview/session-overview-model.ts (every top-level name the classic
// session-overview-model.js declared), for the tests that drive a page by them (testing/page-names/README.md).
// defineOverviewLazyGlobals defines on `target` the constants made from SessionViewModel as accessors that make them when
// first read, and the functions the module calls through `own` as accessors over that table, so a stub a test
// assigns reaches those calls.
import { overviewConstant, overviewLazyNames, overviewModelPage } from '../../../../src/renderer/views/overview/session-overview-model';
import { defineOwnFunctions, pageWindow, publishValues } from '../../publish';
import type { Target } from '../../publish';

export function defineOverviewLazyGlobals(target: Target): void {
  for (const name of overviewLazyNames) {
    Object.defineProperty(target, name, { configurable: true, enumerable: true, get: () => overviewConstant(name) });
  }
  defineOwnFunctions(target, overviewModelPage.calls);
}

export function installSessionOverviewModel(target: Target = pageWindow()): void {
  publishValues(target, overviewModelPage.published);
  defineOverviewLazyGlobals(target);
}
