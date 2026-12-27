// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commits tab of a merge request's page: its commits, oldest first as GitLab gives them, each with who wrote it and when.
import type { ReactElement } from 'react';
import { When } from '../../pull-requests/commits-checks';
import type { MrCtx } from './mr-actions';
import { loadPart } from './mr-controller';
import type { CommitView } from './model';
import { PartShell } from './PartShell';

function Commit({ commit }: Readonly<{ commit: CommitView }>): ReactElement {
  return (
    <div className="pr-commit-row">
      <div className="pr-commit" data-sha={commit.sha}>
        <span className="pr-commit-main">
          <span className="pr-commit-title" title={commit.message}>
            {commit.title}
          </span>
        </span>
        <span className="pr-commit-meta">
          {commit.authorName} <When iso={commit.authoredAt} />
        </span>
        {commit.url ? (
          <button
            type="button"
            className="pr-sha mono pr-link-btn"
            title="Open the commit on GitLab"
            onClick={() => {
              void window.api.openExternal(commit.url);
            }}
          >
            {commit.shortId}
          </button>
        ) : (
          <span className="pr-sha mono">{commit.shortId}</span>
        )}
      </div>
    </div>
  );
}

export function Commits({ ctx }: Readonly<{ ctx: MrCtx }>): ReactElement {
  const { ctl, iid, detail, head } = ctx;
  return (
    <PartShell
      part={detail.commits}
      what="commits"
      retry={() => {
        void loadPart(ctl, iid, 'commits');
      }}
      more={() => {
        void window.api.openExternal(`${head.url}/commits`);
      }}
    >
      {(commits) => <div className="pr-commits">{commits.length ? commits.map((commit) => <Commit key={commit.sha} commit={commit} />) : <div className="pr-muted">No commits.</div>}</div>}
    </PartShell>
  );
}
