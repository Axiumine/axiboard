// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Enter does on a row of "Hand over tonight" that is not a todo: pick the project, the repository or the agent, or
// write an hour.
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import type { Choice, Dialogs } from '../../ui/contract';
import { runsWith } from '../agents/model';
import { isClock } from './clock';
import { MOST_PARALLEL, type Draft, type FieldId, type Offered, type Shown } from './hand-over-model';

interface Editing {
  readonly dialogs: Dialogs;
  readonly offered: Offered;
  readonly shown: Shown;
  readonly change: (part: Partial<Draft>) => void;
}

async function pick(dialogs: Dialogs, asked: { title: string; choices: readonly Choice[]; initial: string }, take: (id: string) => void): Promise<void> {
  const picked = await dialogs.pick(asked);
  if (picked !== null) take(picked);
}

async function hour(dialogs: Dialogs, asked: { title: string; initial: string }, take: (time: string) => void): Promise<void> {
  const typed = (await dialogs.prompt({ ...asked, label: 'HH:MM, 24 hours', verb: 'set' }))?.trim();
  if (typed === undefined) return;
  if (isClock(typed)) take(typed);
  else dialogs.notice('Write the time as HH:MM.', 'error');
}

const EDIT: Readonly<Record<FieldId, (editing: Editing) => Promise<void>>> = {
  project: ({ dialogs, offered, shown, change }) =>
    pick(dialogs, { title: 'Project', choices: offered.projects.map(({ id, name }) => ({ id, title: name })), initial: shown.project.id }, (projectId) => {
      // The ticks and the repository are of the project left.
      if (projectId !== shown.project.id) change({ projectId, repository: '', picked: new Set() });
    }),
  repository: ({ dialogs, shown, change }) => pick(dialogs, { title: 'Repository', choices: shown.repositories.map(({ path, name }) => ({ id: path, title: name, detail: path })), initial: shown.draft.repository }, (repository) => change({ repository })),
  agent: ({ dialogs, offered, shown, change }) => pick(dialogs, { title: 'Agent', choices: offered.agents.map((agent) => ({ id: agent.id, title: agent.name, detail: runsWith(agent) })), initial: shown.agent.id }, (profileId) => change({ profileId })),
  from: ({ dialogs, shown, change }) => hour(dialogs, { title: AWAY_WORDS.startAt, initial: shown.draft.from }, (from) => change({ from })),
  to: ({ dialogs, shown, change }) => hour(dialogs, { title: AWAY_WORDS.notAfter, initial: shown.draft.to }, (to) => change({ to })),
  parallel: ({ dialogs, shown, change }) => pick(dialogs, { title: AWAY_WORDS.atOnce, choices: Array.from({ length: MOST_PARALLEL }, (_, at) => ({ id: String(at + 1), title: String(at + 1) })), initial: String(shown.draft.parallel) }, (parallel) => change({ parallel: Number(parallel) })),
};

export const editField = (id: FieldId, editing: Editing): Promise<void> => EDIT[id](editing);
