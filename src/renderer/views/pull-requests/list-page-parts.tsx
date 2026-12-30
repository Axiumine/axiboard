// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pieces of the pages' footers of the Pull Requests list (list.tsx): a page that failed, the pages being read, the
// count and Load more.
import type { ReactElement } from 'react';
import type { ListLive } from './list';

/** A page that could not be read: why, and Retry. */
export function failedPage(error: string, live: ListLive | null): ReactElement {
  return (
    <div className="pr-footer is-error">
      <span>{error}</span>
      <button type="button" className="ws-btn ws-btn--sm" data-act="page-retry" onClick={live ? () => live.pageRetry(null) : undefined}>
        Retry
      </button>
    </div>
  );
}

/** That the pages of `words` pull requests are being read. */
export function readingPages(words: string): ReactElement {
  return (
    <div className="pr-footer">
      <span className="git-loading-dot"></span>
      <span>{`Reading ${words} pull requests…`}</span>
    </div>
  );
}

/** The count under the last page; nothing when there is none to count. */
export function lastCount(total: number, shown: string): ReactElement | null {
  return total ? (
    <div className="pr-footer">
      <span>{shown}</span>
    </div>
  ) : null;
}

/** Load more, off while a page is being read. */
export function loadMore({ loading }: Readonly<{ loading: boolean }>, size: number, live: ListLive | null): ReactElement {
  return (
    <button type="button" className="ws-btn ws-btn--sm pr-more-btn" data-act="page-more" disabled={loading} onClick={live ? () => live.pageMore() : undefined}>
      {loading ? 'Loading…' : `Load ${size} more`}
    </button>
  );
}
