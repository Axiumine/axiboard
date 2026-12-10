// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/overview/dock.ts (every name the classic session-overview-dock.js declared), for the tests
// that drive a page by them (testing/page-names/README.md).
import { overviewDockNames } from '../../../../src/renderer/views/overview/dock';
import { pageWindow, publishValues } from '../../publish';
import type { Target } from '../../publish';

export function installOverviewDock(target: Target = pageWindow()): void {
  publishValues(target, overviewDockNames);
}
