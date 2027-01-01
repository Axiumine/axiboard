// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change a session proposed to a skill, or a new skill: where it comes from, and the difference it makes.
import type { AgentSkill } from '@axiboard/shared/agent-knowledge';
import { isNewSkill, skillText } from '@axiboard/shared/agents-knowledge-skills';
import type { ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys } from '../../ui/hooks';
import { Message } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { backFromDiff, Difference } from './difference';
import { sessionNamer, useOpenSession } from './reads';
import { proposalHead } from './skills-model';
import type { TabProps } from './tab-props';

export interface SkillProposalProps extends Pick<TabProps, 'focused' | 'onDiff'> {
  readonly skill: AgentSkill;
  readonly proposal: NonNullable<AgentSkill['proposal']>;
  readonly close: () => void;
  readonly keys: readonly KeyBinding[];
}

export function SkillProposal({ skill, proposal, focused, onDiff, close, keys }: SkillProposalProps): ReactNode {
  const store = useLiveSessions();
  const visit = useOpenSession();
  const from = proposal.sourceSessionId;
  const source = from ? `proposed by “${sessionNamer(store)(from)}”` : `copied from ${skill.source}`;
  const session: KeyBinding[] = from ? [{ key: 'w', label: 'its session', run: () => visit(from) }] : [];
  useKeys(focused, [...keys, ...session, backFromDiff(close)]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text="Proposed: not used until you accept it" tone="accent" />
      <Message text={proposalHead(skill, proposal, source)} />
      <Difference path="SKILL.md" before={isNewSkill(skill) ? '' : skillText(skill)} after={skillText(proposal)} focused={focused} onDiff={onDiff} />
    </box>
  );
}
