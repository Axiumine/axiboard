// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change of the instructions that waits: its difference, what the trials said of it, and the yes and the no.
import type { InstructionProposal, TrialRun } from '@axiboard/shared/agent-trials';
import { proposalScore } from '@axiboard/shared/agents-words-overview';
import { useState, type ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { request } from './data';
import { Detail } from './detail';
import { backFromDiff, Difference } from './difference';
import { sessionNamer } from './reads';
import type { TabProps } from './tab-props';

export interface ProposalProps extends Pick<TabProps, 'agent' | 'focused' | 'reload' | 'go' | 'onDiff'> {
  readonly proposal: InstructionProposal;
  readonly run: TrialRun | null;
  readonly close: () => void;
}

export const proposedBy = (proposal: InstructionProposal, nameOf: (sessionId: string) => string): string => (proposal.sourceSessionId ? `proposed by “${nameOf(proposal.sourceSessionId)}”` : 'yours, to try first');

const ACCEPT = { title: 'Accept this change of the instructions?', text: 'It becomes a new revision, used by the sessions started from then on.', yes: 'Accept', allows: true };
const DISCARD = { title: 'Discard this change of the instructions?', text: 'The proposed text is removed. The instructions in use stay.', yes: 'Discard', danger: true };

function useDecide({ agent, proposal, reload, close }: ProposalProps): (accept: boolean) => Promise<void> {
  const { link, dialogs } = useShell();
  return async (accept) => {
    const done = await attempt(dialogs, async () => {
      // Another change may have come while the question stood: only the one that was read is decided.
      const now = await request(link, 'get-agent-trials', agent.id);
      if (now.proposal?.at !== proposal.at) throw new Error('Another change waits now: read it first.');
      await request(link, 'decide-agent-proposal', agent.id, accept);
    });
    reload();
    if (done) close();
  };
}

function useProposalKeys(props: ProposalProps, readWhole: () => void): KeyBinding[] {
  const { dialogs } = useShell();
  const decide = useDecide(props);
  const answer = async (accept: boolean): Promise<void> => {
    if (await dialogs.confirm(accept ? ACCEPT : DISCARD)) await decide(accept);
  };
  return [{ key: 'a', label: 'accept', run: () => void answer(true) }, { key: 'd', label: 'discard', run: () => void answer(false) }, { key: 'w', label: 'read it whole', run: readWhole }, { key: 't', label: 'trials', run: () => props.go('trials') }, backFromDiff(props.close)];
}

function Compared(props: ProposalProps & { readonly readWhole: () => void }): ReactNode {
  const { agent, proposal, run, focused, onDiff, readWhole } = props;
  const store = useLiveSessions();
  const score = proposalScore(proposal, run);
  useKeys(focused, useProposalKeys(props, readWhole));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`A change of the instructions · ${proposedBy(proposal, sessionNamer(store))}`} tone="accent" />
      <Message text={score ? `Trials: ${score}.` : 'Not tried yet. It is not used until you accept it.'} />
      <Difference path="instructions.md" before={agent.instructions} after={proposal.instructions} focused={focused} onDiff={onDiff} />
    </box>
  );
}

export function Proposal(props: ProposalProps): ReactNode {
  const [whole, setWhole] = useState(false);
  if (whole) return <Detail title="The instructions as proposed" text={props.proposal.instructions} focused={props.focused} close={() => setWhole(false)} />;
  return <Compared {...props} readWhole={() => setWhole(true)} />;
}
