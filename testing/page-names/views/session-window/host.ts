// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/session-window/host.ts (every name the classic session-window-host.js declared), for the
// tests that drive a page by them (testing/page-names/README.md). The module calls its own functions through a table,
// so the names are accessors over it: a stub a test assigns to one is the one the module calls.
import { sessionWindowHostPage } from '../../../../src/renderer/views/session-window/host';
import { defineOwnFunctions, pageWindow } from '../../publish';
import type { Target } from '../../publish';

/** The names on any global object (a test's vm context without a window), with no listeners. */
export function defineSessionWindowHostGlobals(target: Target): void {
  defineOwnFunctions(target, sessionWindowHostPage.calls);
}

export function installSessionWindowHost(target: Target = pageWindow()): void {
  defineSessionWindowHostGlobals(target);
}
