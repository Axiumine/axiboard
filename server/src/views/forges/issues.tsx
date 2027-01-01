// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The issues of a repository, on GitHub or on GitLab: the list, an issue's page over it, and the new issue page.
import type { ReactNode } from 'react';
import type { ViewTarget } from '../../ui/contract';
import { usePages, type Pages } from './hooks';
import { IssueList } from './issue-list';
import { IssuePageView } from './issue-page';
import type { IssueService } from './issue-service';
import { NewIssue } from './new-issue';
import { PageStack } from './pages';
import { Pinned, type Repo, RepoGate } from './repo';

type Page = { readonly name: 'list' } | { readonly name: 'new' } | { readonly name: 'issue'; readonly number: number; readonly remote?: string | undefined };

interface ShownProps {
  readonly service: IssueService;
  readonly repo: Repo;
  readonly page: Page;
  readonly focused: boolean;
  readonly onTop: boolean;
  readonly pages: Pages<Page>;
}

function Shown({ service, repo, page, focused, onTop, pages }: ShownProps): ReactNode {
  if (page.name === 'issue') {
    // An issue asked for by its address is read from the remote the address is of.
    const of = page.remote ? { ...repo.pinned, remote: page.remote } : repo.pinned;
    return <Pinned of={of}>{(at) => <IssuePageView service={service} repo={at} number={page.number} focused={focused} onBack={pages.back} />}</Pinned>;
  }
  if (page.name === 'new') {
    const made = (number: number): void => {
      if (number) pages.swap({ name: 'issue', number });
      else pages.back();
    };
    return <Pinned of={repo.pinned}>{(at) => <NewIssue service={service} repo={at} focused={focused} onMade={made} />}</Pinned>;
  }
  return <IssueList service={service} repo={repo} focused={focused} onTop={onTop} onOpen={(number) => pages.open({ name: 'issue', number })} onNew={() => pages.open({ name: 'new' })} />;
}

function Issues({ service, repo, focused, target }: Readonly<{ service: IssueService; repo: Repo; focused: boolean; target: ViewTarget }>): ReactNode {
  const first = Number(target.focusOn?.['number'] ?? 0);
  const remote = target.focusOn?.['remote'];
  const pages = usePages<Page>(() => (first ? [{ name: 'list' }, { name: 'issue', number: first, remote }] : [{ name: 'list' }]), focused);
  return (
    <PageStack pages={pages} focused={focused}>
      {(page, live, onTop) => <Shown service={service} repo={repo} page={page} focused={live} onTop={onTop} pages={pages} />}
    </PageStack>
  );
}

export function IssuesView({ service, target, focused }: Readonly<{ service: IssueService; target: ViewTarget; focused: boolean }>): ReactNode {
  return (
    <RepoGate target={target} focused={focused} service={service.name === 'GitHub' ? 'github' : 'gitlab'}>
      {(repo) => <Issues service={service} repo={repo} focused={focused} target={target} />}
    </RepoGate>
  );
}
