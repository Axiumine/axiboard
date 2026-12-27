// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What every Management page draws the same way: the "reading" line and the
// error block with its "Try again".
import type { Entry, ManageHost } from './types';

export function Loading({ text }: Readonly<{ text: string }>) {
  return (
    <div className="git-loading act-loading">
      <span className="git-loading-dot" />
      {text}
    </div>
  );
}

/** actErrorHtml. */
export function ErrorState({ entry, what, host }: Readonly<{ entry: Entry<unknown>; what: string; host: ManageHost }>) {
  const titles: Record<string, string> = {
    'gh-missing': 'The GitHub CLI is needed',
    'gh-auth': 'Sign in to GitHub',
    'no-github-remote': 'No GitHub remote',
    'not-found': 'Not found on GitHub',
    'rate-limited': 'GitHub needs a pause',
  };
  const title = (entry.errorCode && titles[entry.errorCode]) || `${what} could not be read`;
  const text = entry.errorCode === 'no-github-remote' ? 'GitHub Actions is shown for repositories on GitHub, and this one has no GitHub remote.' : entry.error;
  return (
    <div className="git-empty-state act-empty">
      <div className="git-empty-title">{title}</div>
      <div>{text}</div>
      <button type="button" className="ws-btn ws-btn--sm" data-act="retry" onClick={() => host.retry()}>
        Try again
      </button>
    </div>
  );
}
