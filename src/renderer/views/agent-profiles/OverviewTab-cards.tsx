// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cards of the Overview for what the agent knows and can do: what waits for the user, its actions and its memory.
import type { ReactElement, ReactNode } from 'react';
import type { AgentAction, AgentMemory, AgentSkill } from '../../../../shared/src/agent-knowledge';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { changing } from './agent-changes';
import { useAgentActions, useAgentMemory, useAgentSkills } from './agent-knowledge-reads';
import { sessionAge } from './agent-sessions';
import { runAgentAction } from './ActionsTab-run';
import { pickAgent } from './agents-page';
import { SpaceBar } from './MemoryTab-parts';
import { usedPercent } from './MemoryTab-model';
import { isNewSkill } from './SkillsTab-model';
import { useTrials } from './trials-reads';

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
function Approval({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  return (
    <>
      <div className="ws-card-text">You did not write this agent here. Read its instructions and settings: it starts once you approve it.</div>
      <div className="ws-card-row agp-buttons">
        <button type="button" className="ws-btn ws-btn--sm" onClick={() => void pickAgent(agent.id, 'instructions')}>
          Read the instructions
        </button>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-approve" onClick={() => void changing(() => window.api.approveAgentProfile(agent.id))}>
          Approve
        </button>
      </div>
    </>
  );
}

function Waiting({ text, button, onClick }: Readonly<{ text: string; button: string; onClick: () => void }>): ReactElement {
  return (
    <div className="ws-card-row">
      <span className="agp-line-text">{text}</span>
      <button type="button" className="ws-btn ws-btn--sm agp-review" onClick={onClick}>
        {button}
      </button>
    </div>
  );
}

const proposedOf = (entries: readonly AgentMemory[]): number => entries.filter((entry) => entry.state === 'proposed').length;
const changedOf = (skills: readonly AgentSkill[]): AgentSkill[] => skills.filter((skill) => skill.proposal);

/** The approval, the new instructions, the memories proposed and the changes to skills; nothing when nothing waits. */
export function NeedsYouCard({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement | null {
  const proposed = proposedOf(useAgentMemory(agent.id).data.entries);
  const changed = changedOf(useAgentSkills(agent.id).data);
  const rewritten = useTrials(agent.id).data.proposal !== null;
  const count = proposed + changed.length + Number(rewritten) + Number(!agent.approved);
  if (!count) return null;
  return (
    <Card title="Needs you" meta={`${count} to look at`}>
      {agent.approved ? null : <Approval agent={agent} />}
      {rewritten ? <Waiting text="A change of the instructions" button="See the change" onClick={() => void pickAgent(agent.id, 'instructions')} /> : null}
      {proposed ? <Waiting text={proposed === 1 ? '1 new memory proposed' : `${proposed} new memories proposed`} button="Review" onClick={() => void pickAgent(agent.id, 'memory')} /> : null}
      {changed.map((skill) => (
        <Waiting key={skill.id} text={isNewSkill(skill) ? `A new skill: ${skill.name}` : `A change to the skill ${skill.name}`} button="See the change" onClick={() => void pickAgent(agent.id, 'skills')} />
      ))}
    </Card>
  );
}

function ActionPills({ actions }: Readonly<{ actions: readonly AgentAction[] }>): ReactElement {
  return (
    <div className="agp-pills">
      {actions.map((action) => (
        <button key={action.id} type="button" className="ws-btn ws-btn--sm agp-run" onClick={(event) => runAgentAction(action, { anchor: event.currentTarget })}>
          <Icon svg={PICONS.play(10)} /> {action.name}
        </button>
      ))}
    </div>
  );
}

export function ActionsCard({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  const { data, isRead, error } = useAgentActions(agent.id);
  return <Card title="Actions">{data.length ? <ActionPills actions={data} /> : <div className="ws-card-text agp-dim">{isRead ? error || 'None yet: the Actions tab makes one.' : 'Loading…'}</div>}</Card>;
}

function memoryWords(entries: readonly AgentMemory[]): string {
  const inUse = entries.filter((entry) => entry.state === 'active');
  const proposed = proposedOf(entries);
  const last = inUse.map((entry) => entry.updatedAt).sort((a, b) => b.localeCompare(a))[0];
  const words = [inUse.length === 1 ? '1 memory' : `${inUse.length} memories`, proposed ? `${proposed} to approve` : ''].filter(Boolean).join(', ');
  return last ? `${words}. Last one ${sessionAge(last)}.` : `${words}.`;
}

export function MemoryCard({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  const { data, isRead, error } = useAgentMemory(agent.id);
  const known = isRead && !error;
  return (
    <Card title="Memory" meta={known ? `${usedPercent(data.used, data.budget)}% of what fits` : ''}>
      {known ? (
        <>
          <div className="agp-pad">
            <SpaceBar used={data.used} budget={data.budget} />
          </div>
          <div className="ws-card-text">{memoryWords(data.entries)}</div>
        </>
      ) : (
        <div className="ws-card-text agp-dim">{error || 'Loading…'}</div>
      )}
    </Card>
  );
}
