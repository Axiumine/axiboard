// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/session-window/session-window.ts (every name the classic session-window.js declared), for
// the tests that drive a page by them (testing/page-names/README.md). defineSessionWindowGlobals defines them on any
// global object (a test's vm context without a window): the functions the calls between them go through as
// accessors over that table.
import { sessionWindowPage } from '../../../../src/renderer/views/session-window/session-window';
import { defineOwnFunctions, pageWindow, publishValues } from '../../publish';
import type { Target } from '../../publish';

export function defineSessionWindowGlobals(target: Target): void {
  defineOwnFunctions(target, sessionWindowPage.calls);
  Object.assign(target, sessionWindowPage.constants);
}

export function installSessionWindow(target: Target = pageWindow()): void {
  publishValues(target, { ...sessionWindowPage.functions, ...sessionWindowPage.constants });
  // What a test assigns to one of the names reaches the calls between them.
  defineOwnFunctions(target, sessionWindowPage.calls);
}
