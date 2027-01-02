// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { useMemo, useState } from 'react';

import { ForgeFilters } from '@/components/forges/ForgeFilters';
import { IssueListView } from '@/components/issues/IssueListView';
import { gitlabLine, type GitlabRef } from '@/gitlab/model';
import { reloadGitlab, useIssues } from '@/gitlab/queries';
import { gitlabFilters } from '@/issues/filters';
import { countsText } from '@/issues/model';
import { defaultFilter, isDefaultFilter, validText } from '@axiboard/shared/gitlab-issue-filter';
import { openIssue, refParams } from './parts';

/** GLab Issues: the project's issues on GitLab. */
export function IssuesList({ gitlabRef, active }: { gitlabRef: GitlabRef; active: boolean }) {
  // Not saved, as on the computer.
  const [filter, setFilter] = useState(defaultFilter);
  const query = useIssues(gitlabRef, filter, active);
  const pages = query.data?.pages;
  const rows = useMemo(() => pages?.flatMap((page) => ('items' in page ? page.items.map(gitlabLine) : [])), [pages]);
  const first = pages?.[0];
  const isNarrowed = !isDefaultFilter(filter);
  return (
    <IssueListView
      query={query}
      rows={rows}
      state={filter.state}
      onState={(state) => setFilter({ ...filter, state })}
      filters={
        <ForgeFilters
          search={{ text: filter.search, placeholder: 'Search issues', hint: 'Words of the title or the description', onSearch: (search) => validText(search) && setFilter({ ...filter, search }) }}
          filters={gitlabFilters(filter, { service: 'gitlab-issue', ref: gitlabRef }, setFilter)}
          onClear={isNarrowed ? () => setFilter({ ...defaultFilter(), state: filter.state }) : undefined}
        />
      }
      isNarrowed={isNarrowed}
      counts={first && 'openCount' in first ? countsText(first.openCount, first.closedCount) : ''}
      onOpen={(row) => openIssue(gitlabRef, row.number, row.title)}
      onReload={() => reloadGitlab(gitlabRef)}
      onNew={() => router.push({ pathname: '/gitlab/new-issue', params: refParams(gitlabRef) })}
    />
  );
}
