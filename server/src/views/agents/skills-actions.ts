// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Turning a skill on and off, approving a proposed one, importing and deleting.
import type { AgentSkill } from '@axiboard/shared/agent-knowledge';
import type { Project } from '@axiboard/shared/remote/dto';
import { attempt } from '../../ui/attempt';
import { ask } from './data';
import type { AgentDeps } from './list-actions';

type Deps = Pick<AgentDeps, 'link' | 'dialogs' | 'reload'>;

export async function changeSkill(deps: Deps, work: () => Promise<unknown>): Promise<boolean> {
  const done = await attempt(deps.dialogs, work);
  deps.reload();
  return done;
}

/** With the proposal as it was on screen: the computer refuses when another one waits now. */
export const decideSkill = (deps: Deps, skill: AgentSkill, accept: boolean): Promise<boolean> =>
  changeSkill(deps, async () => {
    if (skill.proposal) await ask(deps.link, 'decide-agent-skill', skill.id, accept, skill.proposal);
  });

export const toggleSkill = (deps: Deps, skill: AgentSkill): Promise<boolean> => changeSkill(deps, () => ask(deps.link, 'set-agent-skill-on', skill.id, !skill.on));

export async function removeSkill(deps: Deps, skill: AgentSkill): Promise<void> {
  if (!(await deps.dialogs.confirm({ title: 'Delete this skill?', text: skill.name, yes: 'Delete', danger: true }))) return;
  await changeSkill(deps, () => ask(deps.link, 'remove-agent-skill', skill.id));
}

export interface SkillWords {
  readonly name: string;
  readonly description: string;
}

/** The name and the description of a skill being written; null when the user leaves. */
export async function askWords(deps: Deps, was: SkillWords): Promise<SkillWords | null> {
  const name = (await deps.dialogs.prompt({ title: 'Name of the skill', label: 'Lower case words joined by -', initial: was.name }))?.trim();
  if (!name) return null;
  const description = (await deps.dialogs.prompt({ title: 'When is it used?', initial: was.description }))?.trim();
  return description ? { name, description } : null;
}

/** Copies one of the skills the computer already has. */
export async function importSkill(deps: Deps, agentId: string, projects: readonly Project[]): Promise<void> {
  const { link, dialogs } = deps;
  await changeSkill(deps, async () => {
    const open = projects.filter((project) => project.status !== 'done');
    const where = await dialogs.pick({ title: 'Skills of', choices: [{ id: '', title: 'This computer' }, ...open.map((project) => ({ id: project.id, title: project.name }))] });
    if (where === null) return;
    const found = await ask(link, 'get-importable-skills', where || null);
    if (!found.length) {
      dialogs.notice('No skills were found there');
      return;
    }
    const path = await dialogs.pick({ title: 'Import a skill', choices: found.map((skill) => ({ id: skill.path, title: skill.name, detail: skill.warnings.length ? `check: ${skill.warnings.join(', ')}` : skill.description })) });
    if (path !== null) await ask(link, 'import-agent-skills', agentId, [path]);
  });
}
