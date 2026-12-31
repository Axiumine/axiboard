// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Writing, approving and deleting what an agent remembers.
import type { AgentMemory, AgentMemoryKind } from '@axiboard/shared/agent-knowledge';
import type { Project } from '@axiboard/shared/remote/dto';
import { attempt } from '../../ui/attempt';
import { ask } from './data';
import type { AgentDeps } from './list-actions';

type Deps = Pick<AgentDeps, 'link' | 'dialogs' | 'reload'>;

const KINDS: readonly { id: AgentMemoryKind; title: string }[] = [
  { id: 'fact', title: 'Fact' },
  { id: 'preference', title: 'Preference' },
  { id: 'lesson', title: 'Lesson' },
];

async function change(deps: Deps, work: () => Promise<unknown>): Promise<void> {
  await attempt(deps.dialogs, work);
  deps.reload();
}

export async function addMemory(deps: Deps, agentId: string, projects: readonly Project[]): Promise<void> {
  const { link, dialogs } = deps;
  const text = (await dialogs.prompt({ title: 'New memory', label: 'One thing to remember, up to 500 characters' }))?.trim();
  if (!text) return;
  const picked = await dialogs.pick({ title: 'What is it?', choices: KINDS });
  const kind = KINDS.find((one) => one.id === picked)?.id;
  if (!kind) return;
  const open = projects.filter((project) => project.status !== 'done');
  const where = await dialogs.pick({ title: 'Where does it hold?', choices: [{ id: '', title: 'Everywhere' }, ...open.map((project) => ({ id: project.id, title: project.name }))] });
  if (where === null) return;
  await change(deps, () => ask(link, 'add-agent-memory', agentId, { text, kind, projectId: where || null }));
}

export async function editMemory(deps: Deps, entry: AgentMemory): Promise<void> {
  const text = (await deps.dialogs.prompt({ title: 'Edit memory', initial: entry.text }))?.trim();
  if (!text || text === entry.text) return;
  await change(deps, () => ask(deps.link, 'change-agent-memory', entry.id, { text }));
}

export const pinMemory = (deps: Deps, entry: AgentMemory): Promise<void> => change(deps, () => ask(deps.link, 'change-agent-memory', entry.id, { pinned: !entry.pinned }));

export const decideMemory = (deps: Deps, entry: AgentMemory, accept: boolean): Promise<void> => change(deps, () => ask(deps.link, 'decide-agent-memory', entry.id, accept));

export async function removeMemory(deps: Deps, entry: AgentMemory): Promise<void> {
  if (!(await deps.dialogs.confirm({ title: 'Delete this memory?', text: entry.text, yes: 'Delete', danger: true }))) return;
  await change(deps, () => ask(deps.link, 'remove-agent-memory', entry.id));
}
