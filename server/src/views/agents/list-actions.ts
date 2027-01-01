// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be done with an agent from the list and from its page: make, copy, archive, reset, delete, move, set as default.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { deleteAgentQuestion, pausedTasksText } from '@axiboard/shared/agents-roster-list';
import { goesToCatalog, RESET_WORDS, resetQuestions } from '@axiboard/shared/agents-roster-settings';
import type { Project } from '@axiboard/shared/remote/dto';
import type { Dialogs, Navigation } from '../../ui/contract';
import type { Link } from '../../link/link';
import { attempt } from '../../ui/attempt';
import { plainText } from '../../ui/plain-text';
import { ask } from './data';

export interface AgentDeps {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly reload: () => void;
}

export const openAgent = ({ navigation }: Pick<AgentDeps, 'navigation'>, id: string): void => navigation.open('agents.page', { focusOn: { id } });

/** One made a moment ago opens on its settings, as on the desktop. */
const openMade = ({ navigation }: Pick<AgentDeps, 'navigation'>, id: string): void => navigation.open('agents.page', { focusOn: { id, tab: 'settings' } });

export const newSessionWith = ({ navigation }: Pick<AgentDeps, 'navigation'>, id: string): void => navigation.open('sessions.new', { focusOn: { agent: id } });

/** Runs a change, says why when it was refused and reads again. */
export async function doChange(deps: Pick<AgentDeps, 'dialogs' | 'reload'>, work: () => Promise<unknown>): Promise<boolean> {
  const done = await attempt(deps.dialogs, work);
  deps.reload();
  return done;
}

/** A blank agent, or one started from a template: made as the desktop makes it, and opened to be named. */
export async function createAgent(deps: AgentDeps, templateId?: string): Promise<void> {
  await attempt(deps.dialogs, async () => {
    const made = await ask(deps.link, 'create-agent-profile', templateId ? { templateId } : {});
    deps.reload();
    openMade(deps, made.id);
  });
}

export const duplicateAgent = (deps: AgentDeps, id: string): Promise<boolean> =>
  doChange(deps, async () => {
    const copy = await ask(deps.link, 'duplicate-agent-profile', id);
    openMade(deps, copy.id);
  });

export const archiveAgent = (deps: AgentDeps, agent: Pick<AgentProfileRow, 'id' | 'status'>): Promise<boolean> => doChange(deps, () => ask(deps.link, 'set-agent-profile-status', agent.id, agent.status === 'archived' ? 'active' : 'archived'));

export const approveAgent = (deps: AgentDeps, id: string): Promise<boolean> => doChange(deps, () => ask(deps.link, 'approve-agent-profile', id));

export async function deleteAgent(deps: AgentDeps, agent: Pick<AgentProfileRow, 'id' | 'name'>): Promise<boolean> {
  // The desktop asks with one text: its first paragraph is the title here.
  const question = deleteAgentQuestion(plainText(agent.name));
  const cut = question.indexOf('\n\n');
  if (!(await deps.dialogs.confirm({ title: question.slice(0, cut), text: question.slice(cut + 2), yes: 'Delete', danger: true }))) return false;
  return doChange(deps, async () => {
    const { pausedSchedules } = await ask(deps.link, 'delete-agent-profile', agent.id);
    const paused = pausedTasksText(pausedSchedules);
    if (paused) deps.dialogs.notice(paused);
  });
}

/** It starts again as new, after a yes to both questions. */
export async function resetAgent(deps: AgentDeps, agent: Pick<AgentProfileRow, 'id' | 'name' | 'catalogId' | 'catalogGone'>): Promise<void> {
  for (const question of resetQuestions(agent.name, goesToCatalog(agent, agent))) if (!(await deps.dialogs.confirm({ ...question, danger: true }))) return;
  await doChange(deps, async () => {
    await ask(deps.link, 'reset-agent-profile', agent.id);
    deps.dialogs.notice(RESET_WORDS.done);
  });
}

/** One step up or down among the agents of the same status. */
export async function moveAgent(deps: AgentDeps, agents: readonly AgentProfileRow[], { id, by }: { id: string; by: 1 | -1 }): Promise<void> {
  const status = agents.find((one) => one.id === id)?.status;
  const group = agents.filter((one) => one.status === status);
  const to = group.findIndex((one) => one.id === id) + by;
  if (to < 0 || to >= group.length) return;
  await doChange(deps, () => ask(deps.link, 'move-agent-profile', id, to));
}

/** The default agent of a project or of one of its tracks; picking the one already set takes it off. */
export async function setDefault(deps: AgentDeps, agent: Pick<AgentProfileRow, 'id' | 'name'>, projects: readonly Project[]): Promise<void> {
  const open = projects.filter((project) => project.status !== 'done');
  if (!open.length) {
    deps.dialogs.notice('No projects on this computer yet');
    return;
  }
  const projectId = await deps.dialogs.pick({ title: `Default agent: ${agent.name}`, choices: open.map((project) => ({ id: project.id, title: project.name })) });
  const project = open.find((one) => one.id === projectId);
  if (!project) return;
  await doChange(deps, async () => {
    const defaults = await ask(deps.link, 'get-agent-defaults', project.id);
    const places = [{ id: project.id, title: 'The project', now: defaults.project }, ...project.tracks.filter((track) => track.status !== 'done').map((track) => ({ id: track.id, title: track.name, now: defaults.tracks[track.id] ?? null }))];
    const picked = places.length === 1 ? project.id : await deps.dialogs.pick({ title: 'Default for', choices: places.map((place) => ({ id: place.id, title: place.title, detail: place.now === agent.id ? 'is the default: pick to remove' : '' })) });
    const place = places.find((one) => one.id === picked);
    if (!place) return;
    const next = place.now === agent.id ? null : agent.id;
    await ask(deps.link, 'set-agent-default', place.id === project.id ? 'project' : 'track', place.id, next);
    deps.dialogs.notice(next ? `${agent.name} is now the default` : 'No default agent there now');
  });
}
