// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repository tabs of a view of the Git tab. In the tab they go to the top, above the bar of the views: the shell
// draws them (bar-state.ts). A view drawn on its own has them where it is.
import { useLayoutEffect } from 'react';
import type { ReactElement } from 'react';
import type { GitViewId } from '../../../../shared/src/git-views';
import { RepoTabs } from '../../ui/RepoTabs';
import type { RepoTabsProps } from '../../ui/RepoTabs';
import { hasGitBar, publishRepoRow } from './bar-state';

export interface WorkspaceRepoTabsProps extends RepoTabsProps {
  projectId: string;
  view: GitViewId;
}

export function WorkspaceRepoTabs({ projectId, view, ...row }: WorkspaceRepoTabsProps): ReactElement | null {
  const inTab = hasGitBar(projectId);
  useLayoutEffect(() => {
    if (inTab) publishRepoRow(projectId, view, row);
  });
  return inTab ? null : <RepoTabs {...row} />;
}
