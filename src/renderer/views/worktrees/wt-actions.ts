// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's actions and their dialogs, one of each for the tab, its menus and its dialogs. They paint through
// the tab (worktrees-tab.tsx), which imports this module: its paint functions are given (wt-painters.ts).
import { createWorktreeActionDialogs } from './worktrees-action-dialogs';
import type { WtActionDialogs } from './worktrees-action-dialogs';
import { createWorktreeActions } from './worktrees-actions';
import type { WtActions } from './worktrees-actions';
import { wtFormDialog } from './WtFormDialog';
import { wtPainters } from './wt-painters';

let actions: WtActions | null = null;
/** The tab's actions, painting through the tab. Made when first wanted. */
export function wtActions(): WtActions {
  if (!actions) {
    actions = createWorktreeActions({
      paintTab: (project, state, body) => wtPainters.paintWorktreesTab(project, state, body),
      paintList: (project, state, body) => wtPainters.paintWorktreeList(project, state, body),
      formDialog: (options) => wtFormDialog(options),
    });
  }
  return actions;
}

let actionDialogs: WtActionDialogs | null = null;
/** The prune, merged and settings dialogs, over wtActions (made when first wanted). */
export function wtActionDialogs(): WtActionDialogs {
  if (!actionDialogs) actionDialogs = createWorktreeActionDialogs(wtActions());
  return actionDialogs;
}
