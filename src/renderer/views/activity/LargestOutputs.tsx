// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions that gave back the most, the largest first: what fills the context of the agents. Only the size is kept of an
// answer, so the text is read in the conversation of its session, where Show goes.
import type { ReactElement } from 'react';
import type { ActivityLargeOutput, ActivitySession } from '../../../../shared/src/activity-types';
import { ActionRow } from './ActionRow';
import { openConversation } from './openers';
import { sessionLink } from './session-link';

interface LargestOutputsProps {
  actions: readonly ActivityLargeOutput[];
  sessions: readonly ActivitySession[];
  onOpenSession: (sessionId: string) => void;
}

export function LargestOutputs({ actions, sessions, onOpenSession }: Readonly<LargestOutputsProps>): ReactElement {
  return (
    <section className="ac-section" id="ac-largest">
      <h3 className="ac-h">Largest outputs</h3>
      <div className="ac-card">
        <ul className="ac-action-list">
          {actions.map(action => (
            <ActionRow key={action.id} action={action} showSize session={sessionLink(action, sessions, onOpenSession)}
              onShow={() => openConversation(action.sessionId, action.title, { id: action.callId, at: action.at })} />
          ))}
        </ul>
      </div>
    </section>
  );
}
