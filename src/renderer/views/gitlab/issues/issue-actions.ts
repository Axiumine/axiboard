// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the page of an open issue does to it, one function for each thing a button or a menu offers: each is a change
// to GitLab (issue-controller.ts, change) and then the page read again. They answer { ok } or { error }, so what asked
// can show the error where it was asked.
import { DELETE_COMMENT_TEXT, deleteIssueText } from '../../../../../shared/src/issues-model';
import { confirmDestructive } from '../../../ui/form-dialog';
import type { IssuesController } from './controller';
import { change, changeIssue } from './issue-controller';
import type { Answer, IssueDetail, IssueHead, IssuesTarget, Message, Milestone } from './model';

/** What an action of the open issue's page works on. */
export interface IssueCtx {
  ctl: IssuesController;
  /** The project the issue is in. */
  target: IssuesTarget;
  number: number;
  detail: IssueDetail;
  head: IssueHead;
}

const run = (ctx: IssueCtx, params: Record<string, unknown>): Promise<Answer> => changeIssue(ctx.ctl, ctx.number, params);

/** The text being edited is shown again as it was: the edit is over. */
function endEdit(ctx: IssueCtx): void {
  ctx.detail.editing = null;
  ctx.ctl.bump();
}

export async function saveTitle(ctx: IssueCtx, title: string): Promise<Answer> {
  const answer = await run(ctx, { kind: 'title', title });
  if (answer.ok) endEdit(ctx);
  return answer;
}

/** The issue's own description, or one of its notes. */
export async function saveText(ctx: IssueCtx, message: Message, text: string): Promise<Answer> {
  const description = message.id === ctx.head.id;
  const answer = await run(ctx, description ? { kind: 'body', body: text } : { kind: 'comment-edit', noteId: Number(message.id), body: text });
  if (answer.ok) endEdit(ctx);
  return answer;
}

/** A reaction given (or, for one the account gave, taken back), on the issue or on one of its notes. */
export function react(ctx: IssueCtx, message: Message, name: string): Promise<Answer> {
  const given = message.reactions.find((item) => item.name === name && item.mine);
  const noteId = message.id === ctx.head.id ? {} : { noteId: Number(message.id) };
  return run(ctx, given?.mineId ? { kind: 'unreact', awardId: Number(given.mineId), ...noteId } : { kind: 'react', name, ...noteId });
}

export async function deleteComment(ctx: IssueCtx, message: Message): Promise<Answer | null> {
  if (!(await confirmDestructive(DELETE_COMMENT_TEXT))) return null;
  return run(ctx, { kind: 'comment-delete', noteId: Number(message.id) });
}

/** A comment, and with `then` the issue closed or reopened at the same time. */
export async function comment(ctx: IssueCtx, text: string, then: 'close' | 'reopen' | null = null): Promise<Answer> {
  if (text.trim()) {
    const added = await run(ctx, { kind: 'comment', body: text });
    if (!added.ok || !then) return added;
  }
  if (then) return run(ctx, { kind: then });
  return { error: 'Write something first.' };
}

/** The labels the page holds, made what was chosen (by name): only what changed is sent. */
export async function setLabels(ctx: IssueCtx, held: string[], chosen: string[]): Promise<Answer | null> {
  const add = chosen.filter((name) => !held.includes(name));
  const remove = held.filter((name) => !chosen.includes(name));
  if (!add.length && !remove.length) return null;
  return run(ctx, { kind: 'labels', add, remove });
}

/** The assignees, made who was chosen (by id): GitLab takes the whole list. */
export async function setAssignees(ctx: IssueCtx, held: string[], chosen: string[]): Promise<Answer | null> {
  if (held.length === chosen.length && held.every((id) => chosen.includes(id))) return null;
  return run(ctx, { kind: 'assignees', assigneeIds: chosen });
}

export const setMilestone = (ctx: IssueCtx, milestone: Milestone | null): Promise<Answer> => run(ctx, { kind: 'milestone', ...(milestone && { milestoneId: milestone.id }) });

/** The due date (YYYY-MM-DD) set, or taken away with null. */
export async function setDueDate(ctx: IssueCtx, date: string | null): Promise<Answer> {
  const answer = await run(ctx, { kind: 'due-date', ...(date && { dueDate: date }) });
  if (answer.ok) endEdit(ctx);
  return answer;
}

export const setConfidential = (ctx: IssueCtx, confidential: boolean): Promise<Answer> => run(ctx, { kind: 'confidential', confidential });

export const setLocked = (ctx: IssueCtx, locked: boolean): Promise<Answer> => run(ctx, { kind: locked ? 'lock' : 'unlock' });

/** The issue is deleted from GitLab, after asking; the list is shown again. */
export async function deleteIssue(ctx: IssueCtx): Promise<Answer | null> {
  if (!(await confirmDestructive(deleteIssueText(ctx.number, 'GitLab')))) return null;
  const answer = await change(ctx.ctl, { kind: 'delete', number: ctx.number, confirmed: true });
  if (answer.ok) {
    ctx.ctl.data.details.delete(ctx.number);
    ctx.ctl.go({ kind: 'list' });
  }
  return answer;
}
