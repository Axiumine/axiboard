// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words for a skill, the text its changes are compared on, and what is wrong with one being written.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import { AGENT_SKILL_BODY_MAX, AGENT_SKILL_DESCRIPTION_MAX, AGENT_SKILL_NAME_MAX, isAgentSkillName } from './agent-knowledge';
import type { AgentImportableSkill, AgentSkill, AgentSkillDraft } from './agent-knowledge';

/** How many files that cannot be copied are named. */
const MOST_LEFT_OUT = 3;

const usedText = (used: number): string => {
  if (!used) return 'never';
  return used === 1 ? '1 time' : `${used} times`;
};

/** Where a skill came from, when the user did not write it here. */
const sourceText = (source: string): string => (source === 'session' ? 'proposed by a session' : `from ${source}`);

const filesTitle = (count: number): string => (count === 1 ? '1 more file' : `${count} more files`);

/** What a skill found on the computer brings beside its text, and what of it cannot come; '' for one with nothing else. */
function foundFilesText({ files = [], leftOut = [] }: Pick<AgentImportableSkill, 'files' | 'leftOut'>): string {
  const more = leftOut.length > MOST_LEFT_OUT ? ` and ${leftOut.length - MOST_LEFT_OUT} more` : '';
  return [files.length ? `with ${filesTitle(files.length)}` : '', leftOut.length ? `left out: ${leftOut.slice(0, MOST_LEFT_OUT).join(', ')}${more}` : ''].filter(Boolean).join(' · ');
}

/** The files a change that waits takes away from the skill, or none: a change of the text alone leaves them. An older computer names no file. */
function filesTakenAway({ files = [], proposal }: Partial<Pick<AgentSkill, 'files'>> & Pick<AgentSkill, 'proposal'>): string[] {
  const kept = proposal?.files;
  return kept ? files.map(({ path }) => path).filter((path) => !kept.some((file) => file.path === path)) : [];
}

/** The size of a text, in a few characters. */
const fileSize = (characters: number): string => (characters < 1000 ? `${characters} characters` : `${Math.round(characters / 1000)}k characters`);

/** A skill as its SKILL.md reads, so that a change of the name or the description shows in the diff too. */
const skillText = ({ name, description, body }: Pick<AgentSkill, 'name' | 'description' | 'body'>): string => `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}`;

/** A proposal for a skill that has no approved text yet. */
const isNewSkill = (skill: AgentSkill): boolean => !!skill.proposal && !skill.body;

/** Why the draft cannot be saved, or ''. */
function skillProblem({ name, description, body }: AgentSkillDraft, taken: readonly string[]): string {
  if (!name) return 'Give it a name.';
  if (!isAgentSkillName(name)) return `The name is in kebab-case, at most ${AGENT_SKILL_NAME_MAX} characters: safe-migration.`;
  if (taken.includes(name)) return 'This agent has a skill with this name already.';
  if (!description.trim()) return 'Say in a line when to use it.';
  if (description.length > AGENT_SKILL_DESCRIPTION_MAX) return 'The description is too long.';
  if (!body.trim()) return 'Write what the skill does.';
  return body.length > AGENT_SKILL_BODY_MAX ? 'The text is too long.' : '';
}

const SKILL_WORDS = {
  only: 'Used only by this agent. The skills of the project and of your home stay available.',
  empty: 'No skill yet. New skill writes one; Import… copies one you have.',
  namePlaceholder: 'name-in-kebab-case',
  descriptionPlaceholder: 'When to use it, in a line',
  bodyPlaceholder: 'The steps, in Markdown.',
  discard: 'Discard what you wrote of this skill?',
  deleteNote: 'Sessions already open keep it.',
  noneFound: 'No skill found.',
  importNote: 'Each copy waits for your yes here before a session is given it.',
  own: 'Your own skills',
  takesAway: 'It takes away:',
} as const;

const deleteSkillTitle = (name: string): string => `Delete the skill "${name}"?`;

export { usedText, sourceText, filesTitle, foundFilesText, filesTakenAway, fileSize, skillText, isNewSkill, skillProblem, SKILL_WORDS, deleteSkillTitle };
