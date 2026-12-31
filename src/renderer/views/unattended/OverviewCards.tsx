// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// On an agent's Overview: what it used this week, and what of it goes on with nobody there.
import type { ReactElement } from 'react';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { AWAY_WORDS, awayText, countOf } from '../../../../shared/src/agents-away-unattended';
import { openHandOver, openUnattended } from './open';
import { useAgentUsage } from './use-agent-usage';
import { useUnattended } from './use-unattended';

function WeekCard({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  const { usage } = useAgentUsage(agent.id);
  const cost = usage?.costUsd ?? null;
  return (
    <div className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">{AWAY_WORDS.week}</span>
        <span className="ws-card-meta">{usage ? countOf(usage.sessions, 'session') : ''}</span>
      </div>
      <div className="ws-card-text">
        {usage ? <b>{countOf(usage.tokens, 'token')}</b> : <span className="agp-dim">Loading…</span>}
        {usage?.weeklyTokens ? ` of ${usage.weeklyTokens.toLocaleString('en-US')}` : ''}
        {cost === null ? null : (
          <>
            <br />
            At API prices about ${cost.toFixed(2)}
            {usage?.isPartial ? AWAY_WORDS.unknownPrices : ''}
          </>
        )}
      </div>
    </div>
  );
}

function AwayCard({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  const { night } = useUnattended();
  const own = night.filter((item) => item.profileId === agent.id);
  return (
    <div className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">{AWAY_WORDS.away}</span>
      </div>
      <div className="ws-card-text">{awayText(own)}</div>
      <div className="agp-buttons agp-un-actions">
        <button type="button" className="ws-btn ws-btn--sm" onClick={() => void openHandOver({ profileId: agent.id })}>
          {AWAY_WORDS.handOver}…
        </button>
        <button type="button" className="ws-btn ws-btn--sm" onClick={openUnattended}>
          Show
        </button>
      </div>
    </div>
  );
}

export function UnattendedCards({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  return (
    <>
      <WeekCard agent={agent} />
      <AwayCard agent={agent} />
    </>
  );
}
