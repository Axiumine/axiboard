// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar of a merge request: its people, labels and milestone, chosen from what the project has.
import type { MergeRequestCandidatesAnswer } from '@axiboard/shared/remote/dto-gitlab';
import type { Choice } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { pickMany } from '../forges/dialogs';
import { withRemote } from '../forges/repo';
import { editMr, gitlabAnswer, type GitlabContext } from './gitlab-data';
import type { MrContext } from './mr-actions';

type Kind = 'labels' | 'users' | 'milestones' | 'branches';

/** A branch or a label is named; a person and a milestone are sent by id. */
function choicesOf(answer: Extract<MergeRequestCandidatesAnswer, { ok: true }>): Choice[] {
  if (answer.kind === 'labels') return answer.items.map((item) => ({ id: item.name, title: item.name }));
  if (answer.kind === 'users') return answer.items.map((item) => ({ id: String(item.id), title: item.username, detail: item.name }));
  if (answer.kind === 'milestones') return answer.items.map((item) => ({ id: String(item.id), title: item.title }));
  return answer.items.map((item) => ({ id: item.name, title: item.name, ...(item.default ? { detail: 'default' } : {}) }));
}

/** What may be chosen, or an error. */
export async function candidates({ link, ref }: GitlabContext, kind: Kind, query = ''): Promise<Choice[]> {
  const answer = gitlabAnswer(await link.request('get-gitlab-merge-request-candidates', ref.projectId, ref.folder, withRemote(ref, { kind, ...(query ? { query } : {}) })));
  return 'kind' in answer ? choicesOf(answer) : [];
}

/** Runs a change of the sidebar, saying why it could not read the choices. */
async function trying(context: GitlabContext, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    context.dialogs.notice(messageOf(error), 'error');
  }
}

export const editPeople = (context: MrContext, side: 'assignees' | 'reviewers'): Promise<void> =>
  trying(context, async () => {
    const before = context.head[side].map((person) => String(person.id));
    const chosen = await pickMany(context.dialogs, side === 'assignees' ? 'Assignees' : 'Reviewers', await candidates(context, 'users'), before);
    if (!chosen || (chosen.size === before.length && before.every((id) => chosen.has(id)))) return;
    await editMr(context, { kind: side, iid: context.head.iid, userIds: [...chosen].map(Number) });
  });

export const editLabels = (context: MrContext): Promise<void> =>
  trying(context, async () => {
    const before = context.head.labels.map((label) => label.name);
    const chosen = await pickMany(context.dialogs, 'Labels', await candidates(context, 'labels'), before);
    if (!chosen) return;
    const add = [...chosen].filter((name) => !before.includes(name));
    const remove = before.filter((name) => !chosen.has(name));
    if (add.length || remove.length) await editMr(context, { kind: 'labels', iid: context.head.iid, add, remove });
  });

export const editMilestone = (context: MrContext): Promise<void> =>
  trying(context, async () => {
    const current = String(context.head.milestone?.id ?? 0);
    const choices = [{ id: '0', title: 'No milestone' }, ...(await candidates(context, 'milestones'))];
    const chosen = await context.dialogs.pick({ title: 'Milestone', choices, initial: current });
    if (chosen !== null && chosen !== current) await editMr(context, { kind: 'milestone', iid: context.head.iid, milestoneId: Number(chosen) });
  });
