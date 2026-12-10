// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/sessions-tab/sessions-tab.ts (every name the classic sessions-tab.js declared), for the
// tests that drive a page by them (testing/page-names/README.md). defineSessionsTabGlobals defines them on any global
// object (a test's vm context without a window): the functions the calls between them go through as accessors over
// that table.
import { sessionsTabPage } from '../../../../src/renderer/views/sessions-tab/sessions-tab';
import { defineOwnFunctions, pageWindow, publishValues } from '../../publish';
import type { Target } from '../../publish';

export function defineSessionsTabGlobals(target: Target): void {
  defineOwnFunctions(target, sessionsTabPage.calls);
  Object.assign(target, sessionsTabPage.constants);
}

export function installSessionsTab(target: Target = pageWindow()): void {
  publishValues(target, { ...sessionsTabPage.functions, ...sessionsTabPage.constants });
}
