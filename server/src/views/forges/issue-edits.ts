// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done to an issue: asked through dialogs where it takes a choice or a yes, and sent to the forge.
import type { IssueChange, RepoRef } from '@axiboard/shared/issues-model';
import { titleProblem } from '@axiboard/shared/pulls-detail-model';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { editableText, plainText } from '../../ui/plain-text';
import { pickMany, written } from './dialogs';
import type { Change } from './hooks';
import type { IssueAction, IssueRead, IssueService, IssueSide, Option } from './issue-service';
import { joined } from './text';

export interface IssueContext {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly change: Change;
  readonly ref: RepoRef;
  readonly service: IssueService;
}

export function send({ change, service, link, ref }: IssueContext, params: Record<string, unknown>, done: string): Promise<boolean> {
  return change.send(() => service.edit(link, ref, params), done, `${service.name} did not do it.`);
}

/**
 * A comment, starting from `quoted` when a message is quoted, with what is to be known of it in `note`. The editor
 * (writer.tsx) keeps it until it is sent.
 */
export async function commentOn(context: IssueContext, issue: IssueRead, quoted = '', note = ''): Promise<void> {
  if (!issue.comment) {
    context.dialogs.notice(issue.locked || `Sign in to ${context.service.name} to comment.`, 'error');
    return;
  }
  if (!context.change.ready()) return;
  const body = await written(context.dialogs, `Comment on #${issue.page.number}`, quoted, joined(note, issue.locked));
  if (body !== null) await send(context, issue.comment(body), 'Comment added.');
}

/** "Close issue" with a comment, as the buttons under the desktop's box: the comment first, then the state. */
export async function commentAnd(context: IssueContext, comment: (body: string) => Record<string, unknown>, change: IssueChange): Promise<void> {
  if (!context.change.ready()) return;
  const body = await written(context.dialogs, `${change.title} with a comment`);
  if (body !== null && (await send(context, comment(body), 'Comment added.'))) await send(context, change.params, `${change.title}: done.`);
}

/** The description or a comment written anew; an empty description is a description too. */
export async function editText(context: IssueContext, what: string, body: string, change: (body: string) => Record<string, unknown>): Promise<void> {
  if (!context.change.ready()) return;
  // Others may have written it: no control character of theirs reaches the field.
  const shown = editableText(body);
  const next = await context.dialogs.prompt({ title: `Edit ${what}`, verb: 'save', initial: shown, multiline: true });
  if (next !== null && next !== shown) await send(context, change(next), 'Saved.');
}

export async function retitle(context: IssueContext, issue: IssueRead): Promise<void> {
  if (!issue.title) return;
  if (!context.change.ready()) return;
  const title = await context.dialogs.prompt({ title: 'Edit title', label: 'Title', verb: 'save', initial: issue.page.title });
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

/** Lock, pin, delete, due date, confidential: what it takes is asked, then it is sent; `gone` once the issue is. */
export async function runAction(context: IssueContext, action: IssueAction, gone: () => void): Promise<void> {
  if (!context.change.ready()) return;
  const params = await action.ask(context.dialogs);
  if (params && (await send(context, params, 'Done.')) && action.gone) gone();
}

/** What an issue can be given of a kind, by name; asks a name where the forge has more than it gives at once. */
function optionsOf({ dialogs, service, link, ref }: IssueContext, kind: IssueSide['kind'], title: string): Promise<Option[]> {
  return service.options(link, ref, kind, () => dialogs.prompt({ title, label: 'Type a name', verb: 'find' }));
}

/** Several of the options, or one only; null when left. */
export async function chooseOptions(context: IssueContext, { kind, name, chosen, held, single }: Pick<IssueSide, 'kind' | 'name' | 'chosen' | 'held' | 'single'>): Promise<Option[] | null> {
  const { dialogs } = context;
  const read = await optionsOf(context, kind, name);
  // A chosen one that was not read stays a choice, by its name, so that it can be taken off.
  const unread = held.filter((one) => !read.some((other) => other.id === one.id));
  const options = [...unread, ...read].map((one) => ({ id: one.id, title: plainText(one.title) }));
  if (!single) {
    const many = await pickMany(dialogs, name, options, chosen);
    return many && [...many].map((id) => options.find((one) => one.id === id) ?? { id, title: id });
  }
  const id = await dialogs.pick({ title: name, choices: [{ id: '', title: `No ${name.toLowerCase()}` }, ...options], initial: chosen.join('') });
  return id === null ? null : options.filter((one) => one.id === id);
}

export async function changeSide(context: IssueContext, side: IssueSide): Promise<void> {
  try {
    const chosen = await chooseOptions(context, side);
    const params = chosen && side.change(chosen.map((one) => one.id));
    if (params) await send(context, params, `${side.name} saved.`);
  } catch (error) {
    context.dialogs.notice(messageOf(error), 'error');
  }
}
