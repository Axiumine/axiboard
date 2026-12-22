// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/git-graph/parts-island.ts (git-graph-{dialogs,menus,settings,compare}.js), for the tests
// that drive a page by them (testing/page-names/README.md). The menus and the settings publish none.
import { installGitGraphCompare } from './compare/island';
import { installGitGraphDialogs } from './dialogs/island';
import { pageWindow } from '../../publish';

export function installGitGraphParts(target: Record<string, unknown> = pageWindow()): void {
  // The legacy tag order: compare, dialogs, menus, settings.
  installGitGraphCompare(target);
  installGitGraphDialogs(target);
}
