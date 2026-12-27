// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request's page, as GitLab's: its head and tabs, and under them the overview, the commits, the changed files or
// the pipelines.
import type { ReactElement } from 'react';
import { Icon, NoticeLine } from '../../issues/parts';
import { Empty, Reading } from '../parts';
import { Changes } from './Changes';
import { Commits } from './Commits';
import type { MrsController } from './controller';
import { Header } from './Header';
import type { MrSource } from './MrRow';
import type { MrCtx } from './mr-actions';
import { loadMr } from './mr-controller';
import type { MrsData } from './model';
import { Overview } from './Overview';
import { Pipelines } from './Pipelines';

const TABS = { overview: Overview, commits: Commits, changes: Changes, pipelines: Pipelines };

function Failure({ ctl, iid, error }: Readonly<{ ctl: MrsController; iid: number; error: string }>): ReactElement {
  return (
    <Empty title="Could not read the merge request">
      {error}
      <div>
        <button
          type="button"
          className="ws-btn ws-btn--sm"
          id="mr-retry"
          onClick={() => {
            void loadMr(ctl, iid);
          }}
        >
          Try again
        </button>
      </div>
    </Empty>
  );
}

export function MrPage({ ctl, data, source, iid }: Readonly<{ ctl: MrsController; data: MrsData; source: MrSource; iid: number }>): ReactElement {
  const detail = ctl.detailOf(iid);
  let body: ReactElement;
  if (!detail.head) body = detail.error ? <Failure ctl={ctl} iid={iid} error={detail.error} /> : <Reading what="the merge request" />;
  else {
    const ctx: MrCtx = { ctl, iid, detail, head: detail.head };
    const Tab = TABS[detail.tab];
    body = (
      <>
        <Header ctx={ctx} source={source} />
        {detail.error ? <div className="pr-muted is-error">{detail.error}</div> : null}
        <div className="pr-tab-body" role="tabpanel">
          <Tab ctx={ctx} />
        </div>
      </>
    );
  }
  return (
    <div className="git-tab-shell pr-shell iss-shell iss-page">
      <div className="iss-page-top">
        <button type="button" className="ws-btn ws-btn--sm" id="mr-back" onClick={() => ctl.go({ kind: 'list' })}>
          <Icon name="back" size={12} />
          Merge requests
        </button>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" id="mr-refresh" title="Refresh" disabled={detail.loading} onClick={() => ctl.refresh()}>
          <Icon name="refresh" />
        </button>
      </div>
      <NoticeLine notice={data.notice} onClose={() => ctl.notice(null)} />
      {body}
    </div>
  );
}
