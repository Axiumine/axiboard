// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab's dialogs, menus, settings drawer and compare view (R12b):
// what git-graph-dialogs.js, git-graph-menus.js, git-graph-settings.js and
// git-graph-compare.js declared at the top level of the page, published under
// the same names from the TypeScript modules. The Git Graph view and the other
// views call them by these names at call time.
import { installGitGraphCompare } from './compare/island';
import { installGitGraphDialogs } from './dialogs/island';
import { installGitGraphMenus } from './menus/island';
import { installGitGraphSettings } from './settings/island';

export function installGitGraphParts(): void {
  // The legacy tag order: compare, dialogs, menus, settings.
  installGitGraphCompare();
  installGitGraphDialogs();
  installGitGraphMenus();
  installGitGraphSettings();
}
