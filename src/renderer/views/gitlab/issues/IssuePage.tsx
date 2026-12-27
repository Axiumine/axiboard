// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's page, as GitLab's: its title (editable by those who may), state and tools, the description and the
// timeline, the box to comment in, and the sidebar.
import type { ReactElement } from 'react';
import { When } from '../../pull-requests/commits-checks';
import type { GitlabRepository } from '../page-deps';
import { Empty, Reading } from '../parts';
import { Composer } from './Composer';
import type { IssuesController } from './controller';
import { IssueComment } from './IssueComment';
import { saveTitle } from './issue-actions';
import type { IssueCtx } from './issue-actions';
import { loadIssue } from './issue-controller';
import type { IssuesTarget } from './model';
import { ConfidentialMark, Icon, IssueTools, NoticeLine, StateBadge } from './parts';
import type { IssueSource } from './parts';
import { Sidebar } from './Sidebar';
import { Timeline } from './Timeline';
import { fieldsIn } from '../../../../common/unknown-values';

function TitleForm({ ctx, onStop }: Readonly<{ ctx: IssueCtx; onStop: () => void }>): ReactElement {
  return (
    <form
      className="iss-title iss-title-edit"
      onSubmit={(event) => {
        event.preventDefault();
        void saveTitle(ctx, String(fieldsIn(event.currentTarget.elements.namedItem('title')).value));
      }}
    >
      <input
        name="title"
        type="text"
        className="pr-title-input"
        defaultValue={ctx.head.title}
        maxLength={256}
        aria-label="Title"
        autoFocus
        onKeyDown={(event) => {
          if (event.key === 'Escape') onStop();
        }}
      />
      <button type="submit" className="ws-btn ws-btn--sm ws-btn--primary">
        Save
      </button>
      <button type="button" className="ws-btn ws-btn--sm" onClick={onStop}>
        Cancel
      </button>
    </form>
  );
}

function Title({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  const { head, detail, ctl } = ctx;
  const stop = (): void => {
    detail.editing = null;
    ctl.bump();
  };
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
  return <TitleForm ctx={ctx} onStop={stop} />;
}

function Header({ ctx, source }: Readonly<{ ctx: IssueCtx; source: IssueSource }>): ReactElement {
  const { head } = ctx;
  return (
    <div className="iss-header">
      <Title ctx={ctx} />
      <div className="iss-header-line">
        <StateBadge issue={{ state: head.state, stateReason: null }} />
        {head.confidential ? <ConfidentialMark /> : null}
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

function Failure({ ctl, number, error }: Readonly<{ ctl: IssuesController; number: number; error: string }>): ReactElement {
  return (
    <Empty title="Could not read the issue">
      {error}
      <div>
        <button
          type="button"
          className="ws-btn ws-btn--sm"
          id="iss-retry"
          onClick={() => {
            void loadIssue(ctl, number);
          }}
        >
          Try again
        </button>
      </div>
    </Empty>
  );
}

function Conversation({ ctx, source }: Readonly<{ ctx: IssueCtx; source: IssueSource }>): ReactElement {
  const { ctl, detail, number } = ctx;
  return (
    <>
      <Header ctx={ctx} source={source} />
      <div className="pr-conv">
        <div className="pr-conv-main">
          <IssueComment ctx={ctx} message={ctx.head.message} />
          <Timeline ctx={ctx} />
          {detail.error ? <div className="pr-muted is-error">{detail.error}</div> : null}
          {detail.nextPage ? (
            <div className="pr-more">
              <button
                type="button"
                className="ws-btn ws-btn--sm"
                id="iss-timeline-more"
                disabled={detail.loadingMore}
                onClick={() => {
                  void loadIssue(ctl, number, { more: true });
                }}
              >
                {detail.loadingMore ? 'Loading…' : 'Load more'}
              </button>
            </div>
          ) : null}
          <Composer ctx={ctx} />
        </div>
        <Sidebar ctx={ctx} />
      </div>
    </>
  );
}

export function IssuePage({ ctl, repo, target, number }: Readonly<{ ctl: IssuesController; repo: GitlabRepository; target: IssuesTarget; number: number }>): ReactElement {
  const detail = ctl.detailOf(number);
  let body: ReactElement;
  if (!detail.head) body = detail.error ? <Failure ctl={ctl} number={number} error={detail.error} /> : <Reading what="the issue" />;
  else body = <Conversation ctx={{ ctl, target, number, detail, head: detail.head }} source={{ project: ctl.project, repoPath: repo.path, target }} />;
  return (
    <div className="git-tab-shell pr-shell iss-shell iss-page">
      <div className="iss-page-top">
        <button type="button" className="ws-btn ws-btn--sm" id="iss-back" onClick={() => ctl.go({ kind: 'list' })}>
          <Icon name="back" size={12} />
          Issues
        </button>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" id="iss-refresh" title="Refresh" disabled={detail.loading} onClick={() => ctl.refresh()}>
          <Icon name="refresh" />
        </button>
      </div>
      <NoticeLine notice={ctl.data.notice} onClose={() => ctl.notice(null)} />
      {body}
    </div>
  );
}
