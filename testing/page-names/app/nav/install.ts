// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of app/nav/install.ts: `noteScreen` (called by name from the classic scripts and the islands, absent
// in a project or session window) and `NavBack` ({ noteScreen, goBack, history }), for the tests that drive a page by
// them (testing/page-names/README.md). The production install runs first.
import { currentNavBack } from '../../../../src/renderer/app/nav/nav-back';
import { pageWindow } from '../../publish';

export function installNav(target: Record<string, unknown> = pageWindow()): void {
  const nav = currentNavBack();
  if (!nav) return;
  target.NavBack = nav;
  target.noteScreen = nav.noteScreen;
}
