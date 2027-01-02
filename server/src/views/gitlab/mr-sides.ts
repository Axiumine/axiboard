// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar of a merge request: its people, labels and milestone, chosen from what the project has.
import type { MergeRequestCandidatesAnswer } from '@axiboard/shared/remote/dto-gitlab';
import type { Choice } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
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

interface Offered {
  readonly choices: Choice[];
  /** GitLab has more than it gave. */
  readonly more: boolean;
}

async function pageOf({ link, ref }: GitlabContext, kind: Kind, query = ''): Promise<Offered> {
  const answer = gitlabAnswer(await link.request('get-gitlab-merge-request-candidates', ref.projectId, ref.folder, withRemote(ref, { kind, ...(query ? { query } : {}) })));
  return 'kind' in answer ? { choices: choicesOf(answer), more: answer.more } : { choices: [], more: false };
}

/** What may be chosen, or an error. */
export const candidates = async (context: GitlabContext, kind: Kind, query = ''): Promise<Choice[]> => (await pageOf(context, kind, query)).choices;

/** The people or labels to choose from. Where GitLab has more than it gives, a name is asked for first. null when left. */
export async function offeredOf(context: GitlabContext, kind: 'users' | 'labels', title: string): Promise<Choice[] | null> {
  const first = await pageOf(context, kind);
  if (!first.more) return first.choices;
  const name = await context.dialogs.prompt({ title, label: 'Type a name, or nothing for the first ones', verb: 'find' });
  if (name === null) return null;
  return name.trim() ? await candidates(context, kind, name.trim()) : first.choices;
}

/** With what is held already, so that it shows and can be taken off though it was not offered. */
export const withHeld = (offered: readonly Choice[], held: readonly Choice[]): Choice[] => [...held.filter((one) => !offered.some((other) => other.id === one.id)), ...offered];

/** One of the milestones offered, or none ('0'), with `initial` under the cursor; null when left. */
export function pickMilestone({ dialogs }: GitlabContext, offered: readonly Choice[], initial: string): Promise<string | null> {
  const choices = [{ id: '0', title: 'No milestone' }, ...offered.map((one) => ({ ...one, title: plainText(one.title) }))];
  return dialogs.pick({ title: 'Milestone', choices, initial });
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
    const title = side === 'assignees' ? 'Assignees' : 'Reviewers';
    const held = context.head[side].map((person) => ({ id: String(person.id), title: person.username }));
    const before = held.map((person) => person.id);
    const offered = await offeredOf(context, 'users', title);
    if (!offered) return;
    const chosen = await pickMany(context.dialogs, title, withHeld(offered, held), before);
    if (!chosen || (chosen.size === before.length && before.every((id) => chosen.has(id)))) return;
    await editMr(context, { kind: side, iid: context.head.iid, userIds: [...chosen].map(Number) });
  });

export const editLabels = (context: MrContext): Promise<void> =>
  trying(context, async () => {
    const before = context.head.labels.map((label) => label.name);
    const offered = await offeredOf(context, 'labels', 'Labels');
    if (!offered) return;
    const held = before.map((name) => ({ id: name, title: name }));
    const chosen = await pickMany(context.dialogs, 'Labels', withHeld(offered, held), before);
    if (!chosen) return;
    const add = [...chosen].filter((name) => !before.includes(name));
    const remove = before.filter((name) => !chosen.has(name));
    if (add.length || remove.length) await editMr(context, { kind: 'labels', iid: context.head.iid, add, remove });
  });

export const editMilestone = (context: MrContext): Promise<void> =>
  trying(context, async () => {
    const current = String(context.head.milestone?.id ?? 0);
    const offered = await candidates(context, 'milestones');
    const chosen = await pickMilestone(context, offered, current);
    if (chosen !== null && chosen !== current) await editMr(context, { kind: 'milestone', iid: context.head.iid, milestoneId: Number(chosen) });
  });
