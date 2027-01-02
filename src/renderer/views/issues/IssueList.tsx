// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view's list, as GitHub's Issues tab: the search and filters, the open and closed tabs with their
// counts, the issues of the shown repository a page at a time, and New issue.
import type { ReactElement } from 'react';
import { isDefaultQuery } from '../../../../shared/src/issue-query';
import { FilterBar } from './FilterBar';
import { IssueRow } from './IssueRow';
import type { IssuesController } from './controller';
import type { IssuesRepoData } from './model';
import { Empty, Icon, NoticeLine, Reading } from './parts';
import type { IssuesRepository } from './page-deps';

interface ViewProps {
  ctl: IssuesController;
  repo: IssuesRepository;
  data: IssuesRepoData;
}

function Toolbar({ ctl, repo, data }: Readonly<ViewProps>): ReactElement {
  const current = data.remote || data.remotes[0]?.name;
  return (
    <div className="git-tab-top">
      <div className="pr-heading">
        <div className="git-tab-title">Issues</div>
        <div className="git-tab-path" id="iss-summary" title={repo.path}>
          {data.nameWithOwner}
        </div>
      </div>
      <div className="pr-top-actions">
        {data.remotes.length > 1 ? (
          <select className="ws-select pr-remote" id="iss-remote" title="Whose issues are shown" aria-label="Remote" value={current} onChange={(event) => ctl.setRemote(repo.path, event.currentTarget.value)}>
            {data.remotes.map((remote) => (
              <option key={remote.name} value={remote.name}>{`${remote.name} · ${remote.slug}`}</option>
            ))}
          </select>
        ) : null}
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" id="iss-refresh" title="Refresh" disabled={data.loading} onClick={() => ctl.refresh(repo.path)}>
          <Icon name="refresh" />
        </button>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" id="iss-new" onClick={() => ctl.go(repo.path, { kind: 'new' })}>
          <Icon name="plus" size={12} />
          New issue
        </button>
      </div>
    </div>
  );
}

function Failure({ ctl, repo, data }: Readonly<ViewProps>): ReactElement {
  return (
    <Empty title="Could not read the issues">
      {data.error}
      <div>
        <button
          type="button"
          className="ws-btn ws-btn--sm"
          id="iss-retry"
          onClick={() => {
            void ctl.load(repo.path);
          }}
        >
          Try again
        </button>
      </div>
    </Empty>
  );
}

function Rows({ ctl, repo, data }: Readonly<ViewProps>): ReactElement {
  if (!data.items.length) {
    if (data.error) return <Failure ctl={ctl} repo={repo} data={data} />;
    if (data.loading || !data.loadedAt) return <Reading what="issues" />;
    return isDefaultQuery(data.query) ? <Empty title="No open issues">{data.nameWithOwner}</Empty> : <Empty title="No issues match your search">Change the search or the filters, or clear them.</Empty>;
  }
  const source = { project: ctl.project, repoPath: repo.path, nameWithOwner: data.nameWithOwner };
  return (
    <>
      <div className="pr-rows">
        {data.items.map((issue) => (
          <IssueRow key={issue.number} source={source} issue={issue} links={ctl.state.links} onOpen={() => ctl.go(repo.path, { kind: 'issue', number: issue.number })} />
        ))}
      </div>
      {data.error ? <Failure ctl={ctl} repo={repo} data={data} /> : null}
      {data.hasNextPage ? (
        <button
          type="button"
          className="ws-btn ws-btn--sm iss-more"
          id="iss-more"
          disabled={data.loading}
          onClick={() => {
            void ctl.load(repo.path, { more: true });
          }}
        >
          {data.loading ? 'Reading…' : 'Load more'}
        </button>
      ) : null}
    </>
  );
}

export function IssueList({ ctl, repo, data }: Readonly<ViewProps>): ReactElement {
  return (
    <div className="git-tab-shell pr-shell iss-shell">
      <Toolbar ctl={ctl} repo={repo} data={data} />
      <FilterBar ctl={ctl} path={repo.path} data={data} />
      <NoticeLine notice={data.notice} onClose={() => ctl.notice(repo.path, null)} />
      <div className="pr-list" id="iss-list">
        <Rows ctl={ctl} repo={repo} data={data} />
      </div>
    </div>
  );
}
