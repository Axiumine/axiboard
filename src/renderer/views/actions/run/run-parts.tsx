// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces the run page and the job page are put together with: the
// loading and error blocks, the head with its way back, and lookups in what was
// read.
import * as React from 'react';
import { PICONS } from './icons';
import type { Entry, JobInfo, RunViewProps } from './types';
import type { Store } from './store';

export const runKey = (runId: number | string, attempt: number | null | undefined): string => `${runId}@${attempt || ''}`;

const GHOST_ERRORS: Record<string, string> = {
  'gh-missing': 'The GitHub CLI is needed',
  'gh-auth': 'Sign in to GitHub',
  'no-github-remote': 'No GitHub remote',
  'not-found': 'Not found on GitHub',
  'rate-limited': 'GitHub needs a pause',
};

export function ErrorBlock({ entry: e, what, onRetry }: Readonly<{ entry: Entry<unknown>; what: string; onRetry: () => void }>): React.ReactElement {
  const title = (e.errorCode && GHOST_ERRORS[e.errorCode]) || `${what} could not be read`;
  const text = e.errorCode === 'no-github-remote' ? 'GitHub Actions is shown for repositories on GitHub, and this one has no GitHub remote.' : e.error;
  return (
    <div className="git-empty-state act-empty">
      <div className="git-empty-title">{title}</div>
      <div>{text || ''}</div>
      <button type="button" className="ws-btn ws-btn--sm" data-act="retry" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

export function Loading({ text }: Readonly<{ text: string }>): React.ReactElement {
  return (
    <div className="git-loading act-loading">
      <span className="git-loading-dot" />
      {text}
    </div>
  );
}

export function BackHead({ title, onBack }: Readonly<{ title: string; onBack: () => void }>): React.ReactElement {
  return (
    <div className="act-page-head">
      <div className="act-page-title">
        <button type="button" className="act-back act-back--inline" data-act="back" onClick={onBack}>
          {PICONS.back(12)}
        </button>
        <h2>{title}</h2>
      </div>
    </div>
  );
}

/** A commit of the repository, on GitHub's page in the app (a full hash only). */
export function openCommit(host: RunViewProps['host'], repo: RunViewProps['repo'], sha: string | undefined): void {
  if (repo && sha && /^[0-9a-f]{40}$/.test(sha)) host.openWeb(`https://${repo.host}/${repo.owner}/${repo.repo}/commit/${sha}`, sha.slice(0, 7));
}

export function findJob(store: Store, jobId: number | string | undefined): JobInfo | null {
  const e = store.jobs.get(String(jobId));
  if (e?.data?.job) return e.data.job;
  for (const run of store.runs.values()) {
    const job = (run.data?.jobs || []).find((j) => String(j.id) === String(jobId));
    if (job) return job;
  }
  return null;
}
