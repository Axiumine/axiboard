// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paints of the Worktrees tab, which its actions (wt-actions.ts) call: the tab imports the actions, so its paints
// are given here by app/wire/projects.ts.
import { seam } from '../../state/seam';
import type * as Tab from './worktrees-tab';

export type WtPainters = Pick<typeof Tab, 'paintWorktreesTab' | 'paintWorktreeList'>;

export const [wtPainters, setWtPainters] = seam<WtPainters>('the Worktrees tab');
