// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { GitlabIssuesView } from './issues-view';
import { MergeRequestsView } from './mr-view';
import { PipelinesView } from './pipelines-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'gitlab.mrs', title: 'Merge requests', scope: 'project', component: MergeRequestsView, needs: 'get-gitlab-merge-requests' },
  { id: 'gitlab.issues', title: 'GitLab issues', scope: 'project', component: GitlabIssuesView, needs: 'get-gitlab-issues' },
  { id: 'gitlab.pipelines', title: 'Pipelines', scope: 'project', component: PipelinesView, needs: 'get-gitlab-pipelines' },
];
