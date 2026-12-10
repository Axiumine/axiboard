// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/grid/grid-view.ts (the classic grid-view.js's names), for the tests that drive a page by
// them (testing/page-names/README.md): gridCards and gridFocusedSessionId as accessors over the module's variables,
// the functions, and the names the module calls through `gridCalls` as accessors over it, so a stub a test assigns
// reaches those calls.
import {
  gridCalls, gridPageVariables, handleSessionNavKey, initGridObservers, isLineJumpKey, isSessionNavKey, isTextEditingTarget,
} from '../../../../src/renderer/views/grid/grid-view';
import { defineOwnFunctions, pageWindow, publishAccessor, publishValues } from '../../publish';
import type { Target } from '../../publish';

/** The names on any global object (a test's vm context without a window). */
export function defineGridViewGlobals(target: Target): void {
  defineOwnFunctions(target, gridCalls);
}

export function installGridView(target: Target = pageWindow()): void {
  for (const [name, variable] of Object.entries(gridPageVariables)) publishAccessor(target, name, variable.get, variable.set as (value: never) => void);
  publishValues(target, { ...gridCalls, initGridObservers, isLineJumpKey, isTextEditingTarget, isSessionNavKey, handleSessionNavKey });
  // What a test assigns to one of the names reaches the calls between them.
  defineGridViewGlobals(target);
}
