// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the overview of an agent says of what waits for the user.
import type { AgentMemory, AgentSkill } from '@axiboard/shared/agent-knowledge';
import { isNewSkill } from '@axiboard/shared/agents-knowledge-skills';
import { plainText } from '../../ui/kit';

/** Something that waits for the user, and the section of the page where it is seen. */
export interface Need {
  readonly id: string;
  readonly title: string;
  readonly section: string;
}

export interface Waiting {
  readonly approved: boolean;
  /** A change of the instructions waits. */
  readonly rewritten: boolean;
  readonly memory: readonly AgentMemory[];
  readonly skills: readonly AgentSkill[];
}

const proposedWords = (count: number): string => (count === 1 ? '1 new memory proposed' : `${count} new memories proposed`);

const skillWords = (skill: AgentSkill): string => plainText(isNewSkill(skill) ? `A new skill: ${skill.name}` : `A change to the skill ${skill.name}`);

/** The approval, the new instructions, the memories proposed and the changes to skills. */
export function needsOf({ approved, rewritten, memory, skills }: Waiting): Need[] {
  const proposed = memory.filter((entry) => entry.state === 'proposed').length;
  const approval = approved ? [] : [{ id: 'approval', title: 'You did not write this agent here: read its instructions and settings before you approve it', section: 'instructions' }];
  const instructions = rewritten ? [{ id: 'instructions', title: 'A change of the instructions', section: 'instructions' }] : [];
  const memories = proposed ? [{ id: 'memory', title: proposedWords(proposed), section: 'memory' }] : [];
  const changed = skills.filter((skill) => skill.proposal).map((skill) => ({ id: skill.id, title: skillWords(skill), section: 'skills' }));
  return [...approval, ...instructions, ...memories, ...changed];
}
