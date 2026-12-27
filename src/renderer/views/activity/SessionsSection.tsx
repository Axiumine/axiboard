// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sessions: a row for each, the most recent first; a press opens its timeline in place, and the row stays where it is.
import type { ReactElement } from 'react';
import { cliLabel, costText, formatTokens, times, tokenTotal } from '../../../../shared/src/activity-text';
import type { ActivitySession } from '../../../../shared/src/activity-types';
import { formatWhen } from './format';
import { Timeline } from './Timeline';

export interface SessionsSectionProps {
  projectId: string;
  sessions: readonly ActivitySession[];
  /** Whether the project shows tokens and costs. */
  showCost: boolean;
  /** The ids of the sessions whose timeline is open. */
  open: readonly string[];
  onToggle: (sessionId: string) => void;
  round: number;
}

/** What a session's tokens and cost say in a few words; empty when there is nothing to say. */
function usageText({ usage }: ActivitySession): string {
  return usage.length === 0 ? '' : `${formatTokens(usage.reduce((sum, one) => sum + tokenTotal(one), 0))} tokens · ${costText(usage)}`;
}

function SessionRow({ projectId, session, showCost, isOpen, onToggle, round }: Readonly<{ projectId: string; session: ActivitySession; showCost: boolean; isOpen: boolean; onToggle: () => void; round: number }>): ReactElement {
  return (
    <li className={`ac-session${isOpen ? ' is-open' : ''}`} id={`ac-session-${session.sessionId}`}>
      <button type="button" className="ac-session-head" aria-expanded={isOpen} onClick={onToggle}>
        <span className="ac-chevron" aria-hidden="true">
          {isOpen ? '\u25be' : '\u25b8'}
        </span>
        <span className="ac-session-title" title={session.title}>
          {session.title}
        </span>
        <span className="ac-chip">{cliLabel(session.cli)}</span>
        <span className="ac-session-when">{formatWhen(session.startedAt)}</span>
        <span className="ac-session-count">{times(session.actions, 'action')}</span>
        <span className={`ac-session-count${session.errors > 0 ? ' is-error' : ''}`}>{times(session.errors, 'error')}</span>
        {showCost ? <span className="ac-session-usage">{usageText(session)}</span> : null}
      </button>
      {isOpen ? <Timeline projectId={projectId} session={session} round={round} /> : null}
    </li>
  );
}

export function SessionsSection({ projectId, sessions, showCost, open, onToggle, round }: Readonly<SessionsSectionProps>): ReactElement {
  return (
    <section className="ac-section" id="ac-sessions">
      <h3 className="ac-h">Sessions</h3>
      {sessions.length === 0 ? (
        <div className="ac-note">No session did anything in this period.</div>
      ) : (
        <ul className="ac-card ac-session-list">
          {sessions.map((session) => (
            <SessionRow key={session.sessionId} projectId={projectId} session={session} showCost={showCost} isOpen={open.includes(session.sessionId)} onToggle={() => onToggle(session.sessionId)} round={round} />
          ))}
        </ul>
      )}
    </section>
  );
}
