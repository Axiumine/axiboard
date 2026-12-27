// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The top of the Changes view: which repository it is, then its branch, what
// changed and the latest commit.
import * as React from 'react';
import { formatDate } from '../../ui/utils';
import { PICONS, htmlNodes } from './changes-html';
import { gitRepoName, gitSyncText, gitWarnings } from './changes-model';
import type { GitRepo } from './changes-model';

interface RepoHeaderProps {
  repositories: GitRepo[];
  repo: GitRepo;
  readOnly: boolean;
  /** The body shows one repository only: no picker. */
  fixed: boolean;
  onPick: (path: string) => void;
}

export function RepoHeader({ repositories, repo, readOnly, fixed, onPick }: Readonly<RepoHeaderProps>): React.ReactElement {
  return (
    <>
      {repositories.length > 1 && !fixed ? (
        <div className="git-repo-picker" role="tablist" aria-label="Repositories">
          {repositories.map((item, index) => (
            <button
              type="button"
              key={index}
              className={`git-repo-option ${item.path === repo.path ? 'active' : ''}`}
              data-index={index}
              title={item.path}
              onClick={() => {
                onPick(item.path);
              }}
            >
              {gitRepoName(item)}
            </button>
          ))}
        </div>
      ) : null}
      <div className="git-tab-pathline">
        <span className="git-tab-path mono">{repo.path}</span>
        {readOnly ? <span className="git-readonly">Read only</span> : null}
      </div>
    </>
  );
}

function changedLabel(changed: number): string {
  if (!changed) return 'Clean';
  return `${changed} changed file${changed === 1 ? '' : 's'}`;
}

function SummaryTop({ repo }: Readonly<{ repo: GitRepo }>): React.ReactElement {
  const changed = repo.changes.length;
  const branch = repo.detached ? repo.head || 'Detached HEAD' : repo.branch || 'Unknown branch';
  return (
    <div className="git-summary-top">
      <span className="git-branch">
        {htmlNodes(PICONS.branch(14))}
        <span>{branch}</span>
      </span>
      <span className={`git-clean-state ${changed ? 'changed' : 'clean'}`}>{changedLabel(changed)}</span>
    </div>
  );
}

function SummaryMeta({ repo }: Readonly<{ repo: GitRepo }>): React.ReactElement {
  const { insertions, deletions } = repo.stats;
  return (
    <div className="git-summary-meta">
      <span>{gitSyncText(repo)}</span>
      {insertions || deletions ? (
        <span className="git-stat">
          {insertions ? <span className="git-plus">{`+${insertions}`}</span> : null}
          {insertions && deletions ? ' ' : null}
          {deletions ? <span className="git-minus">{`−${deletions}`}</span> : null}
        </span>
      ) : null}
    </div>
  );
}

function LatestCommit({ repo }: Readonly<{ repo: GitRepo }>): React.ReactElement {
  const latest = repo.commits.at(0);
  const date = latest ? new Date(latest.date) : null;
  const when = date && !Number.isNaN(date.getTime()) ? formatDate(date) : '';
  return (
    <div className="git-latest">
      <span className="git-kicker">Latest commit</span>
      {latest ? (
        <>
          <span className="git-latest-subject">{latest.subject}</span>
          <span className="git-latest-meta">
            <span className="mono">{latest.shortHash}</span>
            {` · ${latest.author} · ${when}`}
          </span>
        </>
      ) : (
        <span className="git-empty-inline">No commits yet</span>
      )}
    </div>
  );
}

export function Overview({ repo }: Readonly<{ repo: GitRepo }>): React.ReactElement {
  const warning = gitWarnings(repo);
  return (
    <>
      {warning ? <div className="git-alert">{warning}</div> : null}
      <section className="git-summary">
        <SummaryTop repo={repo} />
        <SummaryMeta repo={repo} />
        <LatestCommit repo={repo} />
      </section>
    </>
  );
}
