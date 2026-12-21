// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The timeline of one session, open in place under its row: its actions from the first, a hundred at a time, with the filter of
// the errors and the way into the conversation.
import type { ReactElement } from 'react';
import type { ActivitySession } from '../../../../shared/src/activity-types';
import { useTabState } from '../factory/tab-state';
import { ActionList } from './ActionList';
import { openConversation } from './openers';
import { useActionPages } from './use-action-pages';

export function Timeline({ projectId, session, round }: Readonly<{ projectId: string; session: ActivitySession; round: number }>): ReactElement {
  const [onlyErrors, setOnlyErrors] = useTabState(projectId, `errors:${session.sessionId}`, false);
  const pages = useActionPages(projectId, { sessionId: session.sessionId, ...(onlyErrors ? { state: 'error' as const } : {}) }, round);
  return (
    <div className="ac-timeline">
      <div className="ac-timeline-bar">
        <label className="ws-check"><input type="checkbox" checked={onlyErrors} onChange={event => setOnlyErrors(event.currentTarget.checked)} />Only errors</label>
        <span className="ws-flex"></span>
        <button type="button" className="ws-ghost ws-ghost--sm" onClick={() => openConversation(session.sessionId, session.title)}>Open the conversation</button>
      </div>
      <ActionList pages={pages} onShow={({ callId, at }) => openConversation(session.sessionId, session.title, { id: callId, at })} empty={onlyErrors ? 'No action of this session failed.' : 'This session has no action in the period.'} />
    </div>
  );
}
