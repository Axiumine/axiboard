// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's page, as GitHub's: its title (editable by those who may), state and tools, the description and the
// timeline, the box to comment in, and the sidebar.
import type { ReactElement } from 'react';
import { When } from '../pull-requests/commits-checks';
import { Composer } from './Composer';
import { IssueComment } from './IssueComment';
import { IssueTools } from './IssueRow';
import type { IssueSource } from './IssueRow';
import { loadIssue } from './issue-controller';
import { saveTitle } from './issue-actions';
import type { IssueCtx } from './issue-actions';
import type { IssuesController } from './controller';
import type { IssuesRepoData } from './model';
import { Empty, Icon, NoticeLine, Reading, StateBadge } from './parts';
import { Sidebar } from './Sidebar';
import { Timeline } from './Timeline';
import type { IssuesRepository } from './page-deps';
import { present } from '../../../common/present';

function TitleForm({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  const { head, detail, ctl } = ctx;
  const save = (input: HTMLInputElement): void => {
    void saveTitle(ctx, input.value);
  };
  return (
    <form
      className="iss-title iss-title-edit"
      onSubmit={(event) => {
        event.preventDefault();
        save(present(event.currentTarget.querySelector('input'), 'title field'));
      }}
    >
      <input
        name="title"
        type="text"
        className="pr-title-input"
        defaultValue={head.title}
        maxLength={256}
        aria-label="Title"
        autoFocus
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            detail.editing = null;
            ctl.bump();
          }
        }}
      />
      <button type="submit" className="ws-btn ws-btn--sm ws-btn--primary">
        Save
      </button>
      <button
        type="button"
        className="ws-btn ws-btn--sm"
        onClick={() => {
          detail.editing = null;
          ctl.bump();
        }}
      >
        Cancel
      </button>
    </form>
  );
}

function Title({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  const { head, detail, ctl } = ctx;
  if (detail.editing !== 'title') {
    return (
      <h2 className="iss-title">
        <span>{head.title}</span>
        <span className="pr-number"> #{head.number}</span>
        {head.can.update ? (
          <button
            type="button"
            className="ws-btn ws-btn--sm"
            onClick={() => {
              detail.editing = 'title';
              ctl.bump();
            }}
          >
            Edit
          </button>
        ) : null}
      </h2>
    );
  }
  return <TitleForm ctx={ctx} />;
}

function Header({ ctx, source }: Readonly<{ ctx: IssueCtx; source: IssueSource }>): ReactElement {
  const { head } = ctx;
  return (
    <div className="iss-header">
      <Title ctx={ctx} />
      <div className="iss-header-line">
        <StateBadge issue={head} />
        <span className="pr-muted">
          {`${head.message.author} opened this issue `}
          <When iso={head.createdAt} />
        </span>
        <span className="pr-muted">{`${head.commentCount} comment${head.commentCount === 1 ? '' : 's'}`}</span>
        <span className="iss-header-tools">
          <IssueTools source={source} issue={head} />
        </span>
      </div>
    </div>
  );
}

function Failure({ ctl, path, number, error }: Readonly<{ ctl: IssuesController; path: string; number: number; error: string }>): ReactElement {
  return (
    <Empty title="Could not read the issue">
      {error}
      <div>
        <button
          type="button"
          className="ws-btn ws-btn--sm"
          id="iss-retry"
          onClick={() => {
            void loadIssue(ctl, path, number);
          }}
        >
          Try again
        </button>
      </div>
    </Empty>
  );
}

function TimelineMore({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  const { ctl, path, number, detail } = ctx;
  return (
    <div className="pr-more">
      <button
        type="button"
        className="ws-btn ws-btn--sm"
        id="iss-timeline-more"
        disabled={detail.loadingMore}
        onClick={() => {
          void loadIssue(ctl, path, number, { more: true });
        }}
      >
        {detail.loadingMore ? 'Loading…' : 'Load more'}
      </button>
    </div>
  );
}

export function IssuePage({ ctl, repo, data, number }: Readonly<{ ctl: IssuesController; repo: IssuesRepository; data: IssuesRepoData; number: number }>): ReactElement {
  const detail = ctl.detailOf(repo.path, number);
  const back = (): void => ctl.go(repo.path, { kind: 'list' });
  let body: ReactElement;
  if (!detail.head) body = detail.error ? <Failure ctl={ctl} path={repo.path} number={number} error={detail.error} /> : <Reading what="the issue" />;
  else {
    const ctx: IssueCtx = { ctl, path: repo.path, number, detail, head: detail.head };
    const source = { project: ctl.project, repoPath: repo.path, nameWithOwner: data.nameWithOwner };
    body = (
      <>
        <Header ctx={ctx} source={source} />
        <div className="pr-conv">
          <div className="pr-conv-main">
            <IssueComment ctx={ctx} message={ctx.head.message} />
            <Timeline ctx={ctx} />
            {detail.error ? <div className="pr-muted is-error">{detail.error}</div> : null}
            {detail.hasNextPage ? <TimelineMore ctx={ctx} /> : null}
            <Composer ctx={ctx} />
          </div>
          <Sidebar ctx={ctx} />
        </div>
      </>
    );
  }
  return (
    <div className="git-tab-shell pr-shell iss-shell iss-page">
      <div className="iss-page-top">
        <button type="button" className="ws-btn ws-btn--sm" id="iss-back" onClick={back}>
          <Icon name="back" size={12} />
          Issues
        </button>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" id="iss-refresh" title="Refresh" disabled={detail.loading} onClick={() => ctl.refresh(repo.path)}>
          <Icon name="refresh" />
        </button>
      </div>
      <NoticeLine notice={data.notice} onClose={() => ctl.notice(repo.path, null)} />
      {body}
    </div>
  );
}
