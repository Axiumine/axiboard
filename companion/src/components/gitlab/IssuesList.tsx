// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { useMemo, useState } from 'react';

import { IssueListView } from '@/components/issues/IssueListView';
import { gitlabLine, type GitlabRef } from '@/gitlab/model';
import { reloadGitlab, useIssues } from '@/gitlab/queries';
import { countsText, type IssueState } from '@/issues/model';
import { openIssue, refParams } from './parts';

/** GLab Issues: the project's issues on GitLab. */
export function IssuesList({ gitlabRef, active }: { gitlabRef: GitlabRef; active: boolean }) {
  const [state, setState] = useState<IssueState>('opened');
  const query = useIssues(gitlabRef, state, active);
  const pages = query.data?.pages;
  const rows = useMemo(() => pages?.flatMap((page) => ('items' in page ? page.items.map(gitlabLine) : [])), [pages]);
  const first = pages?.[0];
  return (
    <IssueListView
      query={query}
      rows={rows}
      state={state}
      onState={setState}
      counts={first && 'openCount' in first ? countsText(first.openCount, first.closedCount) : ''}
      onOpen={(row) => openIssue(gitlabRef, row.number, row.title)}
      onReload={() => reloadGitlab(gitlabRef)}
      onNew={() => router.push({ pathname: '/gitlab/new-issue', params: refParams(gitlabRef) })}
    />
  );
}
