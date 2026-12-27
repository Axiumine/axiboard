// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commits of the queue that are not rejected, one line each: its title, who sent it and since when.
import type { ReactElement } from 'react';
import type { QueueItem } from '../../../common/ipc/merge-queue-api';
import { openStartedSession } from '../activity/openers';
import type { PProject } from '../projects/types';
import { cleanDisplayName, formatDate } from '../../ui/utils';

/** The session's title, wherever in the project it is, else its name in its squad. */
function nameOf({ sessionId, sender }: QueueItem, project: PProject): string {
  // A session of a track is not in the project's own list.
  const all = [...project.sessions, ...(project.tracks ?? []).flatMap((track) => track.sessions)];
  const session = all.find((one) => one.sessionId === sessionId);
  return cleanDisplayName(session?.name || session?.aiTitle || session?.summary) || sender || 'a session';
}

/** The session by its title in the project, else by its name in its squad; a click shows it. */
export function SentBy({ item, project }: Readonly<{ item: QueueItem; project: PProject }>): ReactElement {
  const { sessionId, since } = item;
  const name = nameOf(item, project);
  return (
    <span className="ws-card-meta">
      {sessionId ? (
        <button type="button" id={`mq-sender-${item.id}`} className="fx-link-btn" title="Show this session" onClick={() => openStartedSession(sessionId)}>
          {name}
        </button>
      ) : (
        name
      )}
      {since === null ? null : `, ${formatDate(new Date(since))}`}
    </span>
  );
}

export interface RowsProps {
  items: readonly QueueItem[];
  project: PProject;
  /** A note under an entry, when it has one. */
  note?: (item: QueueItem) => string | null;
  /** Takes an entry out of the queue; left out where that makes no sense. */
  withdraw?: (entryId: string) => void;
  busy?: boolean;
}

export function QueueRows({ items, project, note, withdraw, busy = false }: Readonly<RowsProps>): ReactElement {
  return (
    <ul className="mq-list">
      {items.map((item) => (
        <li key={item.id} className="ws-card">
          <div className="ws-card-row">
            <span className="ws-card-strong" title={item.title}>
              {item.title}
            </span>
            <SentBy item={item} project={project} />
            {withdraw ? (
              <button type="button" id={`mq-withdraw-${item.id}`} className="ws-ghost ws-ghost--sm" aria-label={`Withdraw ${item.title}`} disabled={busy} onClick={() => withdraw(item.id)}>
                Withdraw
              </button>
            ) : null}
          </div>
          {note?.(item) ? <div className="ws-card-text muted">{note(item)}</div> : null}
        </li>
      ))}
    </ul>
  );
}
