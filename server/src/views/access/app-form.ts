// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an app outside Axiboard may do, asked one thing after another.
import { CLIENT_LEVELS, isClientLevel, NAME_MAX, type ClientSpec, type ExternalAppsState } from '../../../../src/common/external-apps';
import type { Choice, Dialogs } from '../../ui/contract';

export const NEW_APP: ClientSpec = { name: '', level: 'read', readsContent: false, everyProject: false, projectIds: [] };

const DONE = 'done';
const EVERY = 'every';

async function askLevel(dialogs: Dialogs, spec: ClientSpec): Promise<ClientSpec | null> {
  const level = await dialogs.pick({ title: 'What it may do', choices: CLIENT_LEVELS.map(({ value, label, help }) => ({ id: value, title: label, detail: help })), initial: spec.level });
  return isClientLevel(level) ? { ...spec, level } : null;
}

async function askContent(dialogs: Dialogs, spec: ClientSpec): Promise<ClientSpec> {
  const readsContent = await dialogs.confirm({
    title: 'Read what was said in sessions?',
    text: 'The messages, the actions of the agents with their results, the notifications and the logs of the tasks. They may hold code and secrets. Without it, the app sees only names and states.',
    yes: 'Let it read',
    danger: true,
    allows: true,
  });
  return { ...spec, readsContent };
}

const projectChoices = (spec: ClientSpec, projects: ExternalAppsState['projects']): Choice[] => [
  { id: DONE, title: 'Done', detail: spec.everyProject ? 'Every project' : `${spec.projectIds.length} chosen` },
  { id: EVERY, title: `${spec.everyProject ? '[x]' : '[ ]'} Every project, also those you add later` },
  ...projects.map(({ id, name }) => ({ id: `p:${id}`, title: `${spec.everyProject || spec.projectIds.includes(id) ? '[x]' : '[ ]'} ${name}`, disabled: spec.everyProject })),
];

const toggled = (ids: readonly string[], id: string): string[] => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]);

/** Ticks projects until "Done". */
async function askProjects(dialogs: Dialogs, spec: ClientSpec, projects: ExternalAppsState['projects']): Promise<ClientSpec | null> {
  let chosen = spec;
  let at = DONE;
  for (;;) {
    const picked = await dialogs.pick({ title: 'Projects it sees', choices: projectChoices(chosen, projects), initial: at });
    if (picked === null) return null;
    if (picked === DONE) return chosen;
    at = picked;
    chosen = picked === EVERY ? { ...chosen, everyProject: !chosen.everyProject } : { ...chosen, projectIds: toggled(chosen.projectIds, picked.slice(2)) };
  }
}

/** The app as the user wants it, or null when they leave. */
export async function askSpec(dialogs: Dialogs, first: ClientSpec, projects: ExternalAppsState['projects']): Promise<ClientSpec | null> {
  const name = await dialogs.prompt({ title: first.name ? 'Edit the app' : 'Add an app', verb: first.name ? 'save' : 'add', label: 'Name, such as Claude on my phone. Its questions to you, and the sessions it starts, carry it.', initial: first.name });
  if (name === null) return null;
  const named = await askLevel(dialogs, { ...first, name: name.trim().slice(0, NAME_MAX) });
  if (!named) return null;
  return askProjects(dialogs, await askContent(dialogs, named), projects);
}
