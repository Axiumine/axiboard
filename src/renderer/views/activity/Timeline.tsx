// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The timeline of one session, open in place under its row: its actions from the first, a hundred at a time, with the filters of
// the errors and of the agents, and the way into the conversation.
import type { ReactElement } from 'react';
import type { ActivitySession } from '../../../../shared/src/activity-types';
import { useTabState } from '../factory/tab-state';
import { ActionList } from './ActionList';
import { AgentFilter } from './AgentFilter';
import { openConversation } from './openers';
import { useActionPages } from './use-action-pages';

export function Timeline({ projectId, session, round }: Readonly<{ projectId: string; session: ActivitySession; round: number }>): ReactElement {
  const [onlyErrors, setOnlyErrors] = useTabState(projectId, `errors:${session.sessionId}`, false);
  const [agent, setAgent] = useTabState(projectId, `agent:${session.sessionId}`, '');
  const pages = useActionPages(projectId, { sessionId: session.sessionId, ...(onlyErrors ? { state: 'error' as const } : {}), ...(agent ? { agentType: agent } : {}) }, round);
  const nothing = onlyErrors ? 'No action of this session failed.' : 'This session has no action in the period.';
  return (
    <div className="ac-timeline">
      <div className="ac-timeline-bar">
        <label className="ws-check">
          <input type="checkbox" checked={onlyErrors} onChange={(event) => setOnlyErrors(event.currentTarget.checked)} />
          Only errors
        </label>
        <span className="ws-flex"></span>
        <button type="button" className="ws-ghost ws-ghost--sm" onClick={() => openConversation(session.sessionId, session.title)}>
          Open the conversation
        </button>
      </div>
      <AgentFilter agents={pages.agents} value={agent} onChange={setAgent} />
      <ActionList pages={pages} onShow={({ callId, at }) => openConversation(session.sessionId, session.title, { id: callId, at })} empty={agent ? 'No action matches.' : nothing} />
    </div>
  );
}
