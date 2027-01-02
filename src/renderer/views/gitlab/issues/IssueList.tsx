// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view's list: the search and filters, the open, closed and all tabs with their counts, the issues of the
// shown repository a page at a time, and New issue.
import type { ReactElement } from 'react';
import { isDefaultFilter } from '../../../../../shared/src/gitlab-issue-filter';
import type { StateFilter } from '../../../../../shared/src/gitlab-issue-filter';
import type { GitlabRepository } from '../page-deps';
import { Empty, Reading } from '../parts';
import { FilterBar } from './FilterBar';
import type { IssuesController } from './controller';
import { IssueRow } from './IssueRow';
import type { IssuesTarget } from './model';
import { Icon, NoticeLine } from './parts';
import type { IssueSource } from './parts';

interface ViewProps {
  ctl: IssuesController;
  repo: GitlabRepository;
  target: IssuesTarget;
}

function Toolbar({ ctl, repo, target }: Readonly<ViewProps>): ReactElement {
  return (
    <div className="git-tab-top">
      <div className="pr-heading">
        <div className="git-tab-title">Issues</div>
        <div className="git-tab-path" id="iss-summary" title={repo.path}>
          {target.path}
        </div>
      </div>
      <div className="pr-top-actions">
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" id="iss-refresh" title="Refresh" disabled={ctl.data.loading} onClick={() => ctl.refresh()}>
          <Icon name="refresh" />
        </button>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" id="iss-new" onClick={() => ctl.go({ kind: 'new' })}>
          <Icon name="plus" size={12} />
          New issue
        </button>
      </div>
    </div>
  );
}

function Failure({ ctl }: Readonly<{ ctl: IssuesController }>): ReactElement {
  return (
    <Empty title="Could not read the issues">
      {ctl.data.error}
      <div>
        <button
          type="button"
          className="ws-btn ws-btn--sm"
          id="iss-retry"
          onClick={() => {
            void ctl.load();
          }}
        >
          Try again
        </button>
      </div>
    </Empty>
  );
}

const NONE_OF: Record<StateFilter, string> = { opened: 'No open issues', closed: 'No closed issues', all: 'No issues' };

function Nothing({ ctl, target }: Readonly<{ ctl: IssuesController; target: IssuesTarget }>): ReactElement {
  const { filter } = ctl.data;
  if (!isDefaultFilter(filter)) return <Empty title="No issues match your search">Change the search or the filters, or clear them.</Empty>;
  return <Empty title={NONE_OF[filter.state]}>{target.path}</Empty>;
}

function Rows({ ctl, repo, target }: Readonly<ViewProps>): ReactElement {
  const { data } = ctl;
  if (!data.items.length) {
    if (data.error) return <Failure ctl={ctl} />;
    if (data.loading || !data.loadedAt) return <Reading what="issues" />;
    return <Nothing ctl={ctl} target={target} />;
  }
  const source: IssueSource = { project: ctl.project, repoPath: repo.path, target };
  return (
    <>
      <div className="pr-rows">
        {data.items.map((issue) => (
          <IssueRow key={issue.number} source={source} issue={issue} links={data.links} onOpen={() => ctl.go({ kind: 'issue', number: issue.number })} />
        ))}
      </div>
      {data.error ? <Failure ctl={ctl} /> : null}
      {data.nextPage ? (
        <button
          type="button"
          className="ws-btn ws-btn--sm iss-more"
          id="iss-more"
          disabled={data.loading}
          onClick={() => {
            void ctl.load({ more: true });
          }}
        >
          {data.loading ? 'Reading…' : 'Load more'}
        </button>
      ) : null}
    </>
  );
}

export function IssueList({ ctl, repo, target }: Readonly<ViewProps>): ReactElement {
  return (
    <div className="git-tab-shell pr-shell iss-shell">
      <Toolbar ctl={ctl} repo={repo} target={target} />
      <FilterBar ctl={ctl} />
      <NoticeLine notice={ctl.data.notice} onClose={() => ctl.notice(null)} />
      <div className="pr-list" id="iss-list">
        <Rows ctl={ctl} repo={repo} target={target} />
      </div>
    </div>
  );
}
