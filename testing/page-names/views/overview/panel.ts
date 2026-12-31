// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/overview/panel.ts (every name the classic session-overview-panel.js declared), for the
// tests that drive a page by them (testing/page-names/README.md). defineOverviewPanelGlobals defines them on any global
// object (a test's vm context without a window), with no listeners: the functions the calls between them go through
// as accessors over that table, overviewSearch as an accessor over the module's variable.
import { overviewPanelPage } from '../../../../src/renderer/views/overview/panel';
import { defineOwnFunctions, pageWindow, publishAccessor, publishValues } from '../../publish';
import type { Target } from '../../publish';

function defineOverviewSearch(target: Target): void {
  publishAccessor(target, 'overviewSearch', overviewPanelPage.overviewSearch.get, overviewPanelPage.overviewSearch.set);
}

export function defineOverviewPanelGlobals(target: Target): void {
  const rest = overviewPanelPage.globals();
  for (const name of Object.keys(overviewPanelPage.functions)) Reflect.deleteProperty(rest, name);
  Object.assign(target, rest);
  defineOwnFunctions(target, overviewPanelPage.calls);
  defineOverviewSearch(target);
}

export function installOverviewPanel(target: Target = pageWindow()): void {
  publishValues(target, overviewPanelPage.globals());
  defineOverviewSearch(target);
}
