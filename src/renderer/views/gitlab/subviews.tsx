// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The views of the GitLab tab: one component for each entry of GITLAB_VIEWS. A view gets the project's folder and
// the GitLab project it is on, and draws under the bar of the tab.
import type { ComponentType } from 'react';
import { GitlabIssuesView } from './issues/GitlabIssuesView';
import { MergeRequestsView } from './mrs/MergeRequestsView';
import { PipelinesView } from './pipelines/PipelinesView';
import type { GitlabView } from './model';
import type { SubviewProps } from './subview-props';

export const SUBVIEWS: Record<GitlabView, ComponentType<SubviewProps>> = {
  mrs: MergeRequestsView,
  issues: GitlabIssuesView,
  pipelines: PipelinesView,
};
