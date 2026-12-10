// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of the page the Pull Requests view may find missing: see page-deps.ts. A leaf module
// (it imports nothing), so the view's helpers can read it without loading the views page-deps.ts imports.

/**
 * What the page offers beyond the always-there calls: every view is part of every window that has
 * this tab, so each is true. The unit tests of a page without one set it to false for the call:
 * the Git Graph's repository list, loader, sorter and state (the repositories come from the
 * project's folders), the Actions view (a job has no "open in Actions"), the Git Graph's relative time (the day, as the
 * date, stands in), the Git workspace's diff lines (plain text stands in) and change tree (a flat list), and the
 * file icons (none stands in).
 */
export interface PrPageHas {
  gitGraph: boolean;
  openActionsRun: boolean;
  relativeTimes: boolean;
  gitDiffLines: boolean;
  changeTree: boolean;
  fileIcons: boolean;
}

export const pageHas: PrPageHas = { gitGraph: true, openActionsRun: true, relativeTimes: true, gitDiffLines: true, changeTree: true, fileIcons: true };
