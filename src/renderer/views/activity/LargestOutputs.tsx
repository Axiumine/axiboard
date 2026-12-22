// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions that gave back the most, the largest first: what fills the context of the agents. Only the size is kept of an
// answer, so the text is read in the conversation of its session.
import type { ReactElement } from 'react';
import type { ActivityLargeOutput } from '../../../../shared/src/activity-types';
import { ActionRow } from './ActionRow';

export function LargestOutputs({ actions, onOpenSession }: Readonly<{ actions: readonly ActivityLargeOutput[]; onOpenSession: (sessionId: string) => void }>): ReactElement {
  return (
    <section className="ac-section" id="ac-largest">
      <h3 className="ac-h">Largest outputs</h3>
      <div className="ac-card">
        <ul className="ac-action-list">
          {actions.map(action => <ActionRow key={action.id} action={action} showSize session={{ title: action.title, onOpen: () => onOpenSession(action.sessionId) }} />)}
        </ul>
      </div>
    </section>
  );
}
