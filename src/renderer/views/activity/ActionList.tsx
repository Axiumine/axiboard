// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of a search with what goes round them: loading, nothing found, the error with its retry, and "Show more".
import type { ReactElement } from 'react';
import type { ActivityAction } from '../../../../shared/src/activity-types';
import { ActionRow } from './ActionRow';
import type { ActionPages } from './use-action-pages';

export interface ActionListProps {
  pages: ActionPages;
  /** What the list says when the search found nothing. */
  empty: string;
  /** A list across sessions: the way into the session of each action, or null when it is not one the tab lists. */
  sessionOf?: (action: ActivityAction) => { title: string; onOpen: () => void };
  /** Shows an action in its conversation. */
  onShow: (action: ActivityAction) => void;
}

export function ActionList({ pages, empty, sessionOf, onShow }: Readonly<ActionListProps>): ReactElement {
  const { actions, more, loading, loadingMore, error, showMore, retry } = pages;
  return (
    <div className="ac-actions">
      {loading ? <div className="ac-note">Loading the actions...</div> : null}
      {!loading && actions.length === 0 && error === null ? <div className="ac-note">{empty}</div> : null}
      {actions.length > 0 ? (
        <ul className="ac-action-list">
          {actions.map((action) => (
            <ActionRow key={action.id} action={action} onShow={() => onShow(action)} {...(sessionOf ? { session: sessionOf(action) } : {})} />
          ))}
        </ul>
      ) : null}
      {error === null ? null : (
        <div className="ac-error" role="alert">
          {error}{' '}
          <button type="button" className="ac-link" onClick={retry}>
            Try again
          </button>
        </div>
      )}
      {more ? (
        <button type="button" className="ws-ghost ws-ghost--sm ac-more" disabled={loadingMore} onClick={showMore}>
          {loadingMore ? 'Loading...' : 'Show more'}
        </button>
      ) : null}
    </div>
  );
}
