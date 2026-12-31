// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change a session proposed to a skill, or a new skill: its diff, and the yes and the no.
import type { ReactElement } from 'react';
import type { AgentSkill } from '../../../../shared/src/agent-knowledge';
import { MergeView } from '../../editor/MergeView';
import { changing } from './agent-changes';
import { sessionNameOf } from './MemoryTab-parts';
import { isNewSkill, skillText } from '../../../../shared/src/agents-knowledge-skills';
import { Warnings } from './SkillsTab-warnings';
import { useOneAtATime } from './useOneAtATime';

export function SkillProposal({ skill, reload }: Readonly<{ skill: AgentSkill; reload: () => void }>): ReactElement | null {
  const { proposal } = skill;
  const [isBusy, once] = useOneAtATime();
  if (!proposal) return null;
  const isNew = isNewSkill(skill);
  const before = isNew ? '' : skillText(skill);
  const after = skillText(proposal);
  const decide = (accept: boolean): void => {
    void once(() => changing(() => window.api.decideAgentSkill(skill.id, accept, proposal)).then(reload));
  };
  return (
    <section className="ws-card" data-skill-proposal={skill.id}>
      <div className="ws-card-h">
        <span className="ws-card-title">{isNew ? `A new skill: ${proposal.name}` : `A change to ${skill.name}`}</span>
        <span className="ws-card-meta">{proposal.sourceSessionId ? `proposed by “${sessionNameOf(proposal.sourceSessionId)}”` : `copied from ${skill.source}`}</span>
      </div>
      {proposal.quote ? <div className="ws-card-text agp-dim">From: “{proposal.quote}”</div> : null}
      <Warnings warnings={skill.warnings} />
      <MergeView key={`${before}\u0000${after}`} className="agp-merge" original={before} modified={after} filename="SKILL.md" readOnly mergeControls={false} />
      <div className="ws-card-row agp-buttons">
        <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-accept" disabled={isBusy} onClick={() => decide(true)}>
          Accept
        </button>
        <button type="button" className="ws-btn ws-btn--sm agp-discard" disabled={isBusy} onClick={() => decide(false)}>
          Discard
        </button>
      </div>
    </section>
  );
}
