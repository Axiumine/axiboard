// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words for a skill, the text its changes are compared on, and what is wrong with one being written.
import { AGENT_SKILL_BODY_MAX, AGENT_SKILL_DESCRIPTION_MAX, AGENT_SKILL_NAME_MAX, isAgentSkillName, type AgentSkill, type AgentSkillDraft } from '../../../../shared/src/agent-knowledge';

export const usedText = (used: number): string => {
  if (!used) return 'never used';
  return used === 1 ? '1 time' : `${used} times`;
};

/** Where a skill came from, when the user did not write it here. */
export const sourceText = (source: string): string => (source === 'session' ? 'proposed by a session' : `from ${source}`);

/** A skill as its SKILL.md reads, so that a change of the name or the description shows in the diff too. */
export const skillText = ({ name, description, body }: Pick<AgentSkill, 'name' | 'description' | 'body'>): string => `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}`;

/** A proposal for a skill that has no approved text yet. */
export const isNewSkill = (skill: AgentSkill): boolean => !!skill.proposal && !skill.body;

/** Why the draft cannot be saved, or ''. */
export function skillProblem({ name, description, body }: AgentSkillDraft, taken: readonly string[]): string {
  if (!name) return 'Give it a name.';
  if (!isAgentSkillName(name)) return `The name is in kebab-case, at most ${AGENT_SKILL_NAME_MAX} characters: safe-migration.`;
  if (taken.includes(name)) return 'This agent has a skill with this name already.';
  if (!description.trim()) return 'Say in a line when to use it.';
  if (description.length > AGENT_SKILL_DESCRIPTION_MAX) return 'The description is too long.';
  if (!body.trim()) return 'Write what the skill does.';
  return body.length > AGENT_SKILL_BODY_MAX ? 'The text is too long.' : '';
}
