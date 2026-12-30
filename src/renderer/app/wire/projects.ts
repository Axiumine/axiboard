// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project list's tree and the Worktrees tab's actions are given of the modules that import them.
import * as drawers from '../../views/projects/drawers-render';
import { setListActions } from '../../views/projects/list-actions';
import * as list from '../../views/projects/list-render';
import * as rows from '../../views/projects/list-rows';
import * as menus from '../../views/projects/menus-items';
import * as order from '../../views/projects/order-drag';
import * as worktreesTab from '../../views/worktrees/worktrees-tab';
import { setWtPainters } from '../../views/worktrees/wt-painters';

export function wireProjects(): void {
  setListActions({ drawers, list, rows, menus, order });
  setWtPainters(worktreesTab);
}
