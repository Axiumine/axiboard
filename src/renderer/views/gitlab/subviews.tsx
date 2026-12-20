// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's views in the Git tab: one component for each. A view gets the project's folder and the GitLab project it
// is on.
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
