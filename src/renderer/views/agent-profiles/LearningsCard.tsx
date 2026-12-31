// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "From its sessions" on the Overview: what comes back often enough to be worth a note, counted with no model. The note
// is a proposal, to accept or edit in Memory.
import type { ReactElement } from 'react';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { LEARNINGS_WORDS } from '../../../../shared/src/agents-learn-words';
import type { AgentLearning } from '../../../common/ipc/agents-facts-api';
import { changing } from './agent-changes';
import { useAgentData } from './agent-knowledge-data';
import { projectName } from './agent-sessions';
import { pickAgent } from './agents-page';

const NONE: AgentLearning[] = [];

function Row({ agentId, learning, reload }: Readonly<{ agentId: string; learning: AgentLearning; reload: () => void }>): ReactElement {
  const { projectId, kind, subject, detail, noted } = learning;
  const propose = (): void => {
    void changing(() => window.api.proposeAgentNote(agentId, { projectId, kind, subject })).then((done) => {
      reload();
      if (done) void pickAgent(agentId, 'memory');
    });
  };
  return (
    <div className="agp-item">
      <div className="agp-item-text">
        <code className="agp-mono" title={subject}>
          {subject.slice(0, 80)}
        </code>
        <span className="agp-dim">
          {detail} · {projectName(projectId)}
        </span>
      </div>
      {noted ? (
        <span className="agp-dim">{LEARNINGS_WORDS.noted}</span>
      ) : (
        <button type="button" className="ws-btn ws-btn--sm agp-propose-note" onClick={propose}>
          {LEARNINGS_WORDS.propose}
        </button>
      )}
    </div>
  );
}

export function LearningsCard({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement | null {
  const { data, reload } = useAgentData<AgentLearning[]>(`learnings:${agent.id}`, () => window.api.getAgentLearnings(agent.id), NONE);
  if (!data.length) return null;
  return (
    <div className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">{LEARNINGS_WORDS.title}</span>
        <span className="ws-card-meta">{LEARNINGS_WORDS.meta}</span>
      </div>
      {data.map((learning) => (
        <Row key={`${learning.projectId}:${learning.kind}:${learning.subject}`} agentId={agent.id} learning={learning} reload={reload} />
      ))}
    </div>
  );
}
