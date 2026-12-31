// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab of an agent: every session it took part in, the latest first.
import type { ReactElement } from 'react';
import type { AgentSessionRow } from '../../../../shared/src/agent-profile';
import { CliIcon } from './agent-look';
import { isSessionBusy, useBusyChanges } from './busy-agents';
import { ResultsCard } from './ResultsCard';
import type { AgentTabProps } from './agent-tabs';
import { howStarted, openAgentSession, projectName, sessionAge, sessionTitleOf, useAgentSessions } from './agent-sessions';

function OpenDot({ session }: Readonly<{ session: AgentSessionRow }>): ReactElement {
  useBusyChanges();
  if (session.attention) return <span className="proj-dot attention" title="Needs input" />;
  return isSessionBusy(session.sessionId) ? <span className="proj-dot running" title="Working" /> : <span className="proj-dot idle" title="Open" />;
}

export function SessionLine({ session }: Readonly<{ session: AgentSessionRow }>): ReactElement {
  const about = [projectName(session.projectId), howStarted(session), session.model].filter(Boolean).join(' · ');
  return (
    <div className="ws-card-row agp-line" data-session-id={session.sessionId}>
      {session.cli ? <CliIcon cli={session.cli} size={14} /> : null}
      <span className="agp-line-text">
        <span className="ws-card-strong">{sessionTitleOf(session)}</span>
        <span className="agp-dim">{about}</span>
      </span>
      {session.running ? <OpenDot session={session} /> : null}
      <span className="agp-dim">{sessionAge(session.startedAt)}</span>
      <button type="button" className="ws-btn ws-btn--sm" onClick={() => openAgentSession(session.sessionId)}>
        Open
      </button>
    </div>
  );
}

export function SessionsTab({ profile }: Readonly<AgentTabProps>): ReactElement {
  const { rows, total, isRead, error, more } = useAgentSessions(profile.id);
  return (
    <div className="agp-page">
      <ResultsCard agentId={profile.id} />
      <div className="ws-card">
        <div className="ws-card-h">
          <span className="ws-card-title">Sessions of this agent</span>
          <span className="ws-card-meta">{total}</span>
        </div>
        {error ? <div className="ws-card-text">{error}</div> : null}
        {!isRead ? <div className="ws-card-text">Loading…</div> : null}
        {isRead && !total && !error ? <div className="ws-card-text">No session yet. New session starts one with this agent.</div> : null}
        {rows.map((session) => (
          <SessionLine key={session.sessionId} session={session} />
        ))}
        {rows.length < total ? (
          <button type="button" className="pane-more agp-more-sessions" onClick={more}>
            Show more
          </button>
        ) : null}
      </div>
    </div>
  );
}
