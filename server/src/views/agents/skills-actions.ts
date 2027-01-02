// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Turning a skill on and off, approving a proposed one, where to import from, and deleting.
import type { AgentSkill } from '@axiboard/shared/agent-knowledge';
import { deleteSkillTitle, SKILL_WORDS } from '@axiboard/shared/agents-knowledge-skills';
import type { Project } from '@axiboard/shared/remote/dto';
import { attempt } from '../../ui/attempt';
import { plainText } from '../../ui/kit';
import { ask } from './data';
import type { AgentDeps } from './list-actions';

type Deps = Pick<AgentDeps, 'link' | 'dialogs' | 'reload'>;

export async function changeSkill(deps: Deps, work: () => Promise<unknown>): Promise<boolean> {
  const done = await attempt(deps.dialogs, work);
  deps.reload();
  return done;
}

/** A change of a skill that waits, as it was on screen. */
interface WaitingChange {
  readonly id: string;
  readonly proposal: NonNullable<AgentSkill['proposal']>;
}

/** After a yes, and with the proposal that was read: the computer refuses when another one waits now. */
export async function decideSkill(deps: Deps, { id, proposal }: WaitingChange, accept: boolean): Promise<boolean> {
  const name = plainText(proposal.name);
  const asked = accept ? { title: `Accept “${name}”?`, text: 'The sessions of the agent read it from now on.', yes: 'Accept', allows: true } : { title: `Reject “${name}”?`, text: 'The proposal is removed.', yes: 'Reject', danger: true };
  if (!(await deps.dialogs.confirm(asked))) return false;
  return changeSkill(deps, () => ask(deps.link, 'decide-agent-skill', id, accept, proposal));
}

export const toggleSkill = (deps: Deps, skill: AgentSkill): Promise<boolean> => changeSkill(deps, () => ask(deps.link, 'set-agent-skill-on', skill.id, !skill.on));

export async function removeSkill(deps: Deps, skill: AgentSkill): Promise<void> {
  if (!(await deps.dialogs.confirm({ title: deleteSkillTitle(skill.name), text: SKILL_WORDS.deleteNote, yes: 'Delete', danger: true }))) return;
  await changeSkill(deps, () => ask(deps.link, 'remove-agent-skill', skill.id));
}

export interface SkillWords {
  readonly name: string;
  readonly description: string;
}

/** The name and the description of a skill being written; null when the user leaves. */
export async function askWords(deps: Deps, was: SkillWords): Promise<SkillWords | null> {
  const name = (await deps.dialogs.prompt({ title: 'Name of the skill', label: 'Lower case words joined by -, such as release-notes', verb: 'set', initial: was.name }))?.trim();
  if (!name) return null;
  const description = (await deps.dialogs.prompt({ title: 'When is it used?', label: SKILL_WORDS.descriptionPlaceholder, verb: 'set', initial: was.description }))?.trim();
  return description ? { name, description } : null;
}

/** Where to look for skills to copy: '' for this computer alone, a project's id, null when the user leaves. */
export function askPlace({ dialogs }: Deps, projects: readonly Project[]): Promise<string | null> {
  const open = projects.filter((project) => project.status !== 'done');
  return dialogs.pick({ title: 'Skills of', choices: [{ id: '', title: SKILL_WORDS.own }, ...open.map((project) => ({ id: project.id, title: `Yours and ${project.name}` }))] });
}
