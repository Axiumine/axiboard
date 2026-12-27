// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab's states while something is read, or could not be.
import type * as React from 'react';
import type { Entry } from './types';

export function Loading({ text }: Readonly<{ text: string }>): React.ReactElement {
  return (
    <div className="git-loading act-loading">
      <span className="git-loading-dot"></span>
      {text}
    </div>
  );
}

const ERROR_TITLES: Record<string, string> = {
  'gh-missing': 'The GitHub CLI is needed',
  'gh-auth': 'Sign in to GitHub',
  'no-github-remote': 'No GitHub remote',
  'not-found': 'Not found on GitHub',
  'rate-limited': 'GitHub needs a pause',
};

export function ErrorBlock({ entry, what = 'GitHub Actions', onRetry }: Readonly<{ entry: Pick<Entry<unknown>, 'error' | 'errorCode'>; what?: string; onRetry?: () => void }>): React.ReactElement {
  const title = (entry.errorCode && ERROR_TITLES[entry.errorCode]) || `${what} could not be read`;
  const text = entry.errorCode === 'no-github-remote' ? 'GitHub Actions is shown for repositories on GitHub, and this one has no GitHub remote.' : entry.error;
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
