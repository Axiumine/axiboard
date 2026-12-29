// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { WorktreesView } from './list-view';

export const VIEWS: readonly ViewDefinition[] = [{ id: 'worktrees.list', title: 'Worktrees', scope: 'project', component: WorktreesView, needs: 'get-project-worktrees' }];
