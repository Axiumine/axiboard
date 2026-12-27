// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of merge requests, as GitLab's page and the Pull Requests tab have it: the toolbar, the search, the filters and
// the state tabs with their counts, the merge requests of the shown project a page at a time, and New merge request.
import type { ReactElement } from 'react';
import { Icon, NoticeLine } from '../../issues/parts';
import { Empty, Reading } from '../parts';
import type { MrsController } from './controller';
import { FilterBar } from './FilterBar';
import { anyOn } from './filters';
import { MrRow } from './MrRow';
import type { MrSource } from './MrRow';
import type { MrsData } from './model';

interface ViewProps {
  ctl: MrsController;
  data: MrsData;
  source: MrSource;
}

function Toolbar({ ctl, data, source }: Readonly<ViewProps>): ReactElement {
  return (
    <div className="git-tab-top">
      <div className="pr-heading">
        <div className="git-tab-title">Merge requests</div>
        <div className="git-tab-path" id="mr-summary" title={source.repoPath}>
          {source.fullPath}
        </div>
      </div>
      <div className="pr-top-actions">
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" id="mr-refresh" title="Refresh" disabled={data.loading} onClick={() => ctl.refresh()}>
          <Icon name="refresh" />
        </button>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" id="mr-new" onClick={() => ctl.go({ kind: 'new' })}>
          <Icon name="plus" size={12} />
          New merge request
        </button>
      </div>
    </div>
  );
}

function Failure({ ctl, data }: Readonly<Omit<ViewProps, 'source'>>): ReactElement {
  return (
    <Empty title="Could not read the merge requests">
      {data.error}
      <div>
        <button
          type="button"
          className="ws-btn ws-btn--sm"
          id="mr-retry"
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

function Rows({ ctl, data, source }: Readonly<ViewProps>): ReactElement {
  if (!data.items.length) {
    if (data.error) return <Failure ctl={ctl} data={data} />;
    if (data.loading || !data.loadedAt) return <Reading what="merge requests" />;
    return anyOn(data.filters) || data.filters.state !== 'opened' ? <Empty title="No merge requests match">Change the search or the filters, or clear them.</Empty> : <Empty title="No open merge requests">{source.fullPath}</Empty>;
  }
  return (
    <>
      <div className="pr-rows">
        {data.items.map((mr) => (
          <MrRow key={mr.iid} source={source} mr={mr} links={data.links} onOpen={() => ctl.go({ kind: 'mr', iid: mr.iid })} />
        ))}
      </div>
      {data.error ? <Failure ctl={ctl} data={data} /> : null}
      {data.nextPage === null ? null : (
        <button
          type="button"
          className="ws-btn ws-btn--sm iss-more"
          id="mr-more"
          disabled={data.loading}
          onClick={() => {
            void ctl.load({ more: true });
          }}
        >
          {data.loading ? 'Reading…' : 'Load more'}
        </button>
      )}
    </>
  );
}

export function MrList({ ctl, data, source }: Readonly<ViewProps>): ReactElement {
  return (
    <div className="git-tab-shell pr-shell iss-shell">
      <Toolbar ctl={ctl} data={data} source={source} />
      <FilterBar ctl={ctl} data={data} />
      <NoticeLine notice={data.notice} onClose={() => ctl.notice(null)} />
      <div className="pr-list" id="mr-list">
        <Rows ctl={ctl} data={data} source={source} />
      </div>
    </div>
  );
}
