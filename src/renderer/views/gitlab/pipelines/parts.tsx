// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces the Pipelines view's pages share: a state's icon, the reading and the failure blocks, the head of
// a page, the pager, a link that opens on GitLab, and the person who started something.
import type { ReactElement, ReactNode } from 'react';
import { ACT_ICONS, PICONS, StateIcon } from '../../actions/run/icons';
import { stateOf } from './format';
import type { Person } from './types';

export { ACT_ICONS, PICONS };

/** The icon of a GitLab status, coloured by its bucket. */
export function Status({ status, allowFailure = false, size = 14 }: Readonly<{ status: string; allowFailure?: boolean; size?: number }>): ReactElement {
  return <StateIcon state={stateOf(status, allowFailure)} size={size} />;
}

export function Loading({ text }: Readonly<{ text: string }>): ReactElement {
  return (
    <div className="git-loading act-loading">
      <span className="git-loading-dot"></span>
      {text}
    </div>
  );
}

const ERROR_TITLES: Record<string, string | undefined> = {
  'glab-missing': 'The GitLab CLI is needed',
  'glab-auth': 'Sign in to GitLab',
  'no-remote': 'No GitLab remote',
  'not-found': 'Not found on GitLab',
  forbidden: 'GitLab says no',
  'rate-limited': 'GitLab needs a pause',
  network: 'GitLab cannot be reached',
};

/** A read that failed: what it was, why, and a button to try again. */
export function ErrorBlock({ error, code, what, onRetry }: Readonly<{ error: string; code: string | null; what: string; onRetry: () => void }>): ReactElement {
  const title = (code && ERROR_TITLES[code]) || `${what} could not be read`;
  return (
    <div className="git-empty-state act-empty">
      <div className="git-empty-title">{title}</div>
      <div>{error}</div>
      <button type="button" className="ws-btn ws-btn--sm" data-act="retry" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

/** Open an address in the browser. */
export function openOutside(url: string | null): void {
  if (url) void window.api.openExternal(url);
}

/** The button that opens a page on GitLab. */
export function OpenOnGitlab({ url }: Readonly<{ url: string | null }>): ReactElement | null {
  if (!url) return null;
  return (
    <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="open-web" title="Open on GitLab" aria-label="Open on GitLab" onClick={() => openOutside(url)}>
      {PICONS.popOut(13)}
    </button>
  );
}

/** The head of a page: the way back, what it is about, its buttons. */
export function PageHead({ title, sub, icon, onBack, children }: Readonly<{ title: string; sub?: ReactNode; icon?: ReactNode; onBack?: () => void; children?: ReactNode }>): ReactElement {
  return (
    <div className="act-page-head">
      <div className="act-page-title">
        {onBack ? (
          <button type="button" className="act-back act-back--inline" data-act="back" title="Back" aria-label="Back" onClick={onBack}>
            {PICONS.back(12)}
          </button>
        ) : null}
        {icon}
        <div>
          <h2>{title}</h2>
          {sub ? <div className="act-subtle">{sub}</div> : null}
        </div>
      </div>
      <div className="act-page-actions">{children}</div>
    </div>
  );
}

/** The pages of a list: the one shown, and the buttons to the one before and the one after. */
export function Pager({ page, nextPage, onPage }: Readonly<{ page: number; nextPage: number | null; onPage: (page: number) => void }>): ReactElement | null {
  if (page <= 1 && nextPage === null) return null;
  return (
    <div className="act-pager">
      <button type="button" className="ws-btn ws-btn--sm" data-act="page-prev" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span>Page {page}</span>
      {nextPage === null ? (
        <button type="button" className="ws-btn ws-btn--sm" data-act="page-next" disabled>
          Next
        </button>
      ) : (
        <button type="button" className="ws-btn ws-btn--sm" data-act="page-next" onClick={() => onPage(nextPage)}>
          Next
        </button>
      )}
    </div>
  );
}

/** The person who started something, by name; the login on hover. */
export function Who({ person }: Readonly<{ person: Person | null }>): ReactElement | null {
  return person ? <span title={`@${person.username}`}>{person.name}</span> : null;
}

/** A line of a head or a row: the parts that are there, with a dot between them. */
export function Dotted({ parts }: Readonly<{ parts: ReactNode[] }>): ReactElement {
  const shown = parts.filter((part): part is ReactNode => part !== null && part !== false && part !== undefined && part !== '');
  return (
    <>
      {shown.map((part, i) => (
        <span key={i}>
          {i ? ' · ' : ''}
          {part}
        </span>
      ))}
    </>
  );
}
