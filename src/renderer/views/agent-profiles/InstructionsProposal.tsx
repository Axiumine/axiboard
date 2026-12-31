// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change of the instructions that waits: its diff, what the trials said of it, and the yes and the no.
import type { ReactElement } from 'react';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { trialScore, type InstructionProposal, type TrialRun } from '../../../../shared/src/agent-trials';
import { MergeView } from '../../editor/MergeView';
import { changing } from './agent-changes';
import { pickAgent } from './agents-page';
import { sessionNameOf } from './MemoryTab-parts';
import { useTrials } from './trials-reads';

/** What the latest run said of this proposal; '' when none ran on it. */
function scoreOf(proposal: InstructionProposal, run: TrialRun | null): string {
  if (run?.proposalAt !== proposal.at || run.state !== 'done') return '';
  return trialScore(run);
}

interface Props {
  agent: AgentProfile;
  proposal: InstructionProposal;
  run: TrialRun | null;
  reload: () => void;
}

function Card({ agent, proposal, run, reload }: Readonly<Props>): ReactElement {
  const score = scoreOf(proposal, run);
  const decide = (accept: boolean): void => {
    void changing(() => window.api.decideAgentProposal(agent.id, accept)).then(reload);
  };
  return (
    <section className="ws-card" data-instructions-proposal={agent.id}>
      <div className="ws-card-h">
        <span className="ws-card-title">A change of the instructions</span>
        <span className="ws-card-meta">{proposal.sourceSessionId ? `proposed by “${sessionNameOf(proposal.sourceSessionId)}”` : 'yours, to try first'}</span>
      </div>
      <div className="ws-card-text">
        {score ? (
          <>
            Trials: <b>{score}</b>.
          </>
        ) : (
          'Not tried yet. It is not used until you accept it.'
        )}
      </div>
      <MergeView key={`${agent.instructions}\u0000${proposal.instructions}`} className="agp-merge" original={agent.instructions} modified={proposal.instructions} filename="instructions.md" readOnly mergeControls={false} />
      <div className="ws-card-row agp-buttons">
        <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-accept" onClick={() => decide(true)}>
          Accept
        </button>
        <button type="button" className="ws-btn ws-btn--sm agp-discard" onClick={() => decide(false)}>
          Discard
        </button>
        <button type="button" className="ws-btn ws-btn--sm" onClick={() => void pickAgent(agent.id, 'trials')}>
          Trials
        </button>
      </div>
    </section>
  );
}

export function InstructionsProposal({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement | null {
  const { data, reload } = useTrials(agent.id);
  return data.proposal ? <Card agent={agent} proposal={data.proposal} run={data.run} reload={reload} /> : null;
}
