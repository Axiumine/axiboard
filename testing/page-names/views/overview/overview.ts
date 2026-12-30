// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/overview/overview.ts (every name the classic session-overview.js declared), for the tests
// that drive a page by them (testing/page-names/README.md). defineOverviewGlobals defines them on any global object
// (a test's vm context without a window), with no listeners: the functions the calls between them go through as
// accessors over that table, the `let`s others read and assign as accessors bound to the module's variables.
import { overviewPage } from '../../../../src/renderer/views/overview/overview';
import { defineOwnFunctions, pageWindow, publishAccessor, publishValues } from '../../publish';
import type { Target } from '../../publish';

function defineVariable(target: Target, name: string, variable: (typeof overviewPage.variables)[string]): void {
  publishAccessor(target, name, variable.get, variable.set as (value: never) => void);
}

export function defineOverviewGlobals(target: Target): void {
  defineOwnFunctions(target, overviewPage.calls);
  Object.assign(target, overviewPage.constants);
  for (const [name, variable] of Object.entries(overviewPage.variables)) defineVariable(target, name, variable);
}

export function installSessionOverview(target: Target = pageWindow()): void {
  publishValues(target, { ...overviewPage.functions, ...overviewPage.constants });
  for (const [name, variable] of Object.entries(overviewPage.variables)) defineVariable(target, name, variable);
}
