// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done to an issue, asked through dialogs, and a new one.
import type { IssueChange, RepoRef } from '@axiboard/shared/issues-model';
import { titleProblem } from '@axiboard/shared/pulls-detail-model';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { pickMany, written } from './dialogs';
import type { Change } from './hooks';
import type { IssueRead, IssueService, IssueSide } from './issue-service';

export interface IssueContext {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly change: Change;
  readonly ref: RepoRef;
  readonly service: IssueService;
}

function send({ change, service, link, ref }: IssueContext, params: Record<string, unknown>, done: string): Promise<boolean> {
  return change.send(() => service.edit(link, ref, params), done, `${service.name} did not do it.`);
}

export async function commentOn(context: IssueContext, issue: IssueRead): Promise<void> {
  if (!issue.comment) {
    context.dialogs.notice('The conversation is locked.', 'error');
    return;
  }
  if (!context.change.ready()) return;
  const body = await written(context.dialogs, `Comment on #${issue.page.number}`);
  if (body !== null) await send(context, issue.comment(body), 'Comment added.');
}

export async function retitle(context: IssueContext, issue: IssueRead): Promise<void> {
  if (!issue.title) return;
  if (!context.change.ready()) return;
  const title = await context.dialogs.prompt({ title: 'Edit title', initial: issue.page.title });
  if (title === null || title.trim() === issue.page.title) return;
  const problem = titleProblem(title);
  if (problem) {
    context.dialogs.notice(problem, 'error');
    return;
  }
  await send(context, issue.title(title.trim()), 'Title saved.');
}

export async function changeIssueState(context: IssueContext, change: IssueChange): Promise<void> {
  const { title, text, confirm: yes, destructive: danger } = change;
  if (await context.dialogs.confirm({ title, text, yes, danger })) await send(context, change.params, `${title}: done.`);
}

/** The new choice of a sidebar, or null when left. */
async function choose(context: IssueContext, side: IssueSide): Promise<string[] | null> {
  const { dialogs, service, link, ref } = context;
  const options = await service.options(link, ref, side.kind, () => dialogs.prompt({ title: side.name, label: 'Type a name' }));
  if (!side.single) {
    const chosen = await pickMany(dialogs, side.name, options, side.chosen);
    return chosen && [...chosen];
  }
  const id = await dialogs.pick({ title: side.name, choices: [{ id: '', title: `No ${side.name.toLowerCase()}` }, ...options], initial: side.chosen[0] ?? '' });
  if (id === null) return null;
  return id ? [id] : [];
}

export async function changeSide(context: IssueContext, side: IssueSide): Promise<void> {
  try {
    const chosen = await choose(context, side);
    const params = chosen && side.change(chosen);
    if (params) await send(context, params, `${side.name} saved.`);
  } catch (error) {
    context.dialogs.notice(messageOf(error), 'error');
  }
}

async function templateOf({ dialogs }: IssueContext, templates: readonly { name: string; title: string; about: string; body: string }[]): Promise<{ title: string; body: string } | null> {
  if (!templates.length) return { title: '', body: '' };
  const choices = templates.map((one, at) => ({ id: String(at), title: one.name, detail: one.about }));
  const chosen = await dialogs.pick({ title: 'New issue', choices: [...choices, { id: 'blank', title: 'Blank issue' }] });
  if (chosen === null) return null;
  return templates[Number(chosen)] ?? { title: '', body: '' };
}

/** Title, description and labels of a new issue, from a template when the repository has some. */
export async function newIssue(context: IssueContext): Promise<void> {
  const { dialogs, service, link, ref } = context;
  if (!context.change.ready()) return;
  try {
    const { templates, create } = await service.templates(link, ref);
    const template = await templateOf(context, templates);
    if (!template) return;
    const title = await dialogs.prompt({ title: 'New issue', label: 'Title', initial: template.title });
    if (title === null) return;
    const problem = titleProblem(title);
    if (problem) {
      dialogs.notice(problem, 'error');
      return;
    }
    const body = await dialogs.prompt({ title: 'Description', initial: template.body, multiline: true });
    if (body === null) return;
    const labels = await pickMany(dialogs, 'Labels', await service.options(link, ref, 'labels'), []);
    if (labels) await send(context, create({ title: title.trim(), body, labels: [...labels] }), 'Issue created.');
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
  }
}
