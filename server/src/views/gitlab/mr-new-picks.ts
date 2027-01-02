// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new merge request is given from what the project has: a branch, people, labels and a milestone.
import type { Choice } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { pickMany } from '../forges/dialogs';
import type { GitlabContext } from './gitlab-data';
import type { NewMr } from './mr-new-model';
import { candidates, offeredOf, withHeld } from './mr-sides';

type Update = (patch: Partial<NewMr>) => void;

/** Says why the choices could not be read; null then. */
async function reading<T>({ dialogs }: GitlabContext, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
    return null;
  }
}

export const pickBranch = (context: GitlabContext, title: string): Promise<string | null> =>
  reading(context, async () => {
    const query = await context.dialogs.prompt({ title, label: 'Find a branch', verb: 'find' });
    if (query === null) return null;
    const choices = await candidates(context, 'branches', query.trim());
    const initial = choices.find((choice) => choice.detail === 'default')?.id;
    return context.dialogs.pick({ title, choices, ...(initial ? { initial } : {}) });
  });

/** Several of the choices, with those the draft holds already, whether they were offered or not. */
async function several(context: GitlabContext, title: 'Assignees' | 'Reviewers' | 'Labels', held: readonly Choice[]): Promise<Choice[] | null> {
  const offered = await offeredOf(context, title === 'Labels' ? 'labels' : 'users', title);
  if (!offered) return null;
  const choices = withHeld(offered, held);
  const chosen = await pickMany(
    context.dialogs,
    title,
    choices,
    held.map((one) => one.id),
  );
  return chosen ? choices.filter((choice) => chosen.has(choice.id)) : null;
}

export async function editDraftPeople(context: GitlabContext, draft: NewMr, side: 'assignees' | 'reviewers', update: Update): Promise<void> {
  const title = side === 'assignees' ? 'Assignees' : 'Reviewers';
  const chosen = await reading(context, () => several(context, title, draft[side]));
  if (chosen) update(side === 'assignees' ? { assignees: chosen } : { reviewers: chosen });
}

export async function editDraftLabels(context: GitlabContext, draft: NewMr, update: Update): Promise<void> {
  const held = draft.labels.map((name) => ({ id: name, title: name }));
  const chosen = await reading(context, () => several(context, 'Labels', held));
  if (chosen) update({ labels: chosen.map((label) => label.id) });
}

export async function editDraftMilestone(context: GitlabContext, draft: NewMr, update: Update): Promise<void> {
  const offered = await reading(context, () => candidates(context, 'milestones'));
  if (!offered) return;
  const choices = [{ id: '0', title: 'No milestone' }, ...offered.map((one) => ({ ...one, title: plainText(one.title) }))];
  const chosen = await context.dialogs.pick({ title: 'Milestone', choices, initial: draft.milestone?.id ?? '0' });
  if (chosen !== null) update({ milestone: offered.find((one) => one.id === chosen) ?? null });
}
