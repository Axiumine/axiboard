// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview tab of an agent: what waits for the user, what it runs on, and its sessions of now and before.
import type { ReactElement, ReactNode } from 'react';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { claudeAccounts, accountLabel } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { changing } from './agent-changes';
import { CLI_NAMES } from './agent-look';
import type { AgentTabProps } from './agent-tabs';
import { useAgentSessions, type SessionList } from './agent-sessions';
import { pickAgent } from './agents-page';
import { PERMISSIONS } from './AllowedSettings';
import { SessionLine } from './SessionsTab';

/** How many of its past sessions Last answers shows. */
const LAST = 5;

function Card({ title, meta, children }: Readonly<{ title: string; meta?: string; children: ReactNode }>): ReactElement {
  return (
    <div className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">{title}</span>
        <span className="ws-card-meta">{meta}</span>
      </div>
      {children}
    </div>
  );
}

/** A profile that was not written by the user does not start until they say it may. */
function NeedsYou({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  return (
    <Card title="Needs you">
      <div className="ws-card-text">You did not write this agent here. Read its instructions and settings: it starts once you approve it.</div>
      <div className="ws-card-row agp-buttons">
        <button type="button" className="ws-btn ws-btn--sm" onClick={() => void pickAgent(agent.id, 'instructions')}>
          Read the instructions
        </button>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-approve" onClick={() => void changing(() => window.api.approveAgentProfile(agent.id))}>
          Approve
        </button>
      </div>
    </Card>
  );
}

/** The permissions that differ from the folder's, in words. */
function permissionsText(agent: AgentProfile): string {
  const own = PERMISSIONS[agent.cli].flatMap(({ key, label, choices }) => {
    const choice = choices.find((one) => one.value === agent.permissions[key]);
    return choice ? [`${label}: ${choice.label}`] : [];
  });
  return own.join(', ') || 'the ones of the folder';
}

function RunsWith({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  useValue(claudeAccounts);
  const account = agent.claudeConfigDir ? accountLabel(agent.claudeConfigDir) : 'Automatic';
  return (
    <Card title="Runs with">
      <div className="ws-card-text">
        <b>{CLI_NAMES[agent.cli]}</b>, {agent.model || 'default model'}, {agent.effort || 'default'} effort
        <br />
        Account: <b>{agent.cli === 'claude' ? account : `${CLI_NAMES[agent.cli]} login`}</b>
        <br />
        Permissions: {permissionsText(agent)}
      </div>
    </Card>
  );
}

function Sessions({ sessions }: Readonly<{ sessions: SessionList }>): ReactElement {
  const working = sessions.rows.filter((session) => session.running);
  const past = sessions.rows.filter((session) => !session.running).slice(0, LAST);
  const empty = <div className="ws-card-text agp-dim">{sessions.isRead ? sessions.error || 'Nothing yet.' : 'Loading…'}</div>;
  return (
    <>
      <Card title="Working now" meta={working.length === 1 ? '1 session' : `${working.length} sessions`}>
        {working.length ? working.map((session) => <SessionLine key={session.sessionId} session={session} />) : empty}
      </Card>
      <Card title="Last answers">{past.length ? past.map((session) => <SessionLine key={session.sessionId} session={session} />) : empty}</Card>
    </>
  );
}

export function OverviewTab({ profile }: Readonly<AgentTabProps>): ReactElement {
  const sessions = useAgentSessions(profile.id);
  return (
    <div className="agp-grid">
      <div className="agp-col">
        {profile.approved ? null : <NeedsYou agent={profile} />}
        <Sessions sessions={sessions} />
      </div>
      <div className="agp-col">
        <Card title="What it is for">
          <div className="ws-card-text">{profile.role || <span className="agp-dim">Not said yet: Settings › What it is for.</span>}</div>
        </Card>
        <RunsWith agent={profile} />
      </div>
    </div>
  );
}
