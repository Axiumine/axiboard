// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { ActionsView } from './actions-view';
import { GithubIssuesView } from './issues-view';
import { PullsView } from './pulls-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'github.pulls', title: 'Pull requests', scope: 'project', component: PullsView, needs: 'get-pull-requests' },
  { id: 'github.issues', title: 'Issues', scope: 'project', component: GithubIssuesView, needs: 'get-issues' },
  { id: 'github.actions', title: 'Actions', scope: 'project', component: ActionsView, needs: 'get-actions-runs' },
];
