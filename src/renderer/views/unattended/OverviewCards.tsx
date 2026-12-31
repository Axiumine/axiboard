// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// On an agent's Overview: what it used this week, and what of it goes on with nobody there.
import type { ReactElement } from 'react';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { openHandOver, openUnattended } from './open';
import { useAgentUsage } from './use-agent-usage';
import { useUnattended } from './use-unattended';

function count(value: number, one: string): string {
  const many = value === 1 ? one : `${one}s`;
  return `${value.toLocaleString('en-US')} ${many}`;
}

function WeekCard({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  const { usage } = useAgentUsage(agent.id);
  const cost = usage?.costUsd ?? null;
  return (
    <div className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">This week</span>
        <span className="ws-card-meta">{usage ? count(usage.sessions, 'session') : ''}</span>
      </div>
      <div className="ws-card-text">
        {usage ? <b>{count(usage.tokens, 'token')}</b> : <span className="agp-dim">Loading…</span>}
        {usage?.weeklyTokens ? ` of ${usage.weeklyTokens.toLocaleString('en-US')}` : ''}
        {cost === null ? null : (
          <>
            <br />
            At API prices about ${cost.toFixed(2)}
            {usage?.isPartial ? ' (some prices are not known)' : ''}
          </>
        )}
      </div>
    </div>
  );
}

function AwayCard({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  const { night } = useUnattended();
  const own = night.filter((item) => item.profileId === agent.id);
  const queued = own.filter((item) => item.status === 'queued' || item.status === 'running').length;
  const review = own.filter((item) => item.status === 'review').length;
  const stopped = own.filter((item) => item.status === 'failed' || item.status === 'missed').length;
  return (
    <div className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">While you are away</span>
      </div>
      <div className="ws-card-text">
        {queued} handed over, {review} to review{stopped ? `, ${stopped} stopped` : ''}
      </div>
      <div className="agp-buttons agp-un-actions">
        <button type="button" className="ws-btn ws-btn--sm" onClick={() => void openHandOver({ profileId: agent.id })}>
          Hand over tonight…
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
