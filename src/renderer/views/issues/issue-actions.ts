// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the page of an open issue does to it, one function for each thing a button or a menu offers: each is a
// change to GitHub (issue-controller.ts, change) and then the page read again. They answer { ok } or
// { error }, so what asked can show the error where it was asked.
import { DELETE_COMMENT_TEXT, deleteIssueText } from '../../../../shared/src/issues-model';
import { confirmDestructive } from '../../ui/form-dialog';
import { change, changeIssue } from './issue-controller';
import type { IssuesController } from './controller';
import type { Answer, IssueHead, IssueDetail, Message, Milestone } from './model';

/** What an action of the open issue's page works on. */
export interface IssueCtx {
  ctl: IssuesController;
  /** The repository's folder. */
  path: string;
  number: number;
  detail: IssueDetail;
  head: IssueHead;
}

const run = (ctx: IssueCtx, params: Record<string, unknown>): Promise<Answer> => changeIssue(ctx.ctl, ctx.path, ctx.number, params);

/** The text being edited is shown again as it was: the edit is over. */
function endEdit(ctx: IssueCtx): void {
  ctx.detail.editing = null;
  ctx.ctl.bump();
}

export async function saveTitle(ctx: IssueCtx, title: string): Promise<Answer> {
  const answer = await run(ctx, { kind: 'title', issueId: ctx.head.id, title });
  if (answer.ok) endEdit(ctx);
  return answer;
}

/** The issue's own description, or one of its comments. */
export async function saveText(ctx: IssueCtx, message: Message, text: string): Promise<Answer> {
  const description = message.id === ctx.head.id;
  const answer = await run(ctx, description ? { kind: 'body', issueId: ctx.head.id, body: text } : { kind: 'comment-edit', type: 'issue', id: message.id, body: text });
  if (answer.ok) endEdit(ctx);
  return answer;
}

export const react = (ctx: IssueCtx, subjectId: string, content: string, mine: boolean): Promise<Answer> => run(ctx, { kind: mine ? 'unreact' : 'react', subjectId, content });

export const hideComment = (ctx: IssueCtx, message: Message, reason: string): Promise<Answer> => run(ctx, { kind: 'comment-hide', id: message.id, reason });

export const showComment = (ctx: IssueCtx, message: Message): Promise<Answer> => run(ctx, { kind: 'comment-unhide', id: message.id });

export async function deleteComment(ctx: IssueCtx, message: Message): Promise<Answer | null> {
  if (!(await confirmDestructive(DELETE_COMMENT_TEXT))) return null;
  return run(ctx, { kind: 'comment-delete', type: 'issue', id: message.id });
}

/** A comment, and with `close` the issue closed (as completed or as not planned) or reopened at the same time. */
export async function comment(ctx: IssueCtx, text: string, then: 'close' | 'not-planned' | 'reopen' | null = null): Promise<Answer> {
  const issueId = ctx.head.id;
  if (text.trim()) {
    const added = await run(ctx, { kind: 'comment', issueId, body: text });
    if (!added.ok || !then) return added;
  }
  if (then === 'reopen') return run(ctx, { kind: 'reopen', issueId });
  if (then) return run(ctx, { kind: 'close', issueId, reason: then === 'not-planned' ? 'NOT_PLANNED' : 'COMPLETED' });
  return { error: 'Write something first.' };
}

/** The labels or the assignees the page holds, made what was chosen: only what changed is sent. */
export async function setIds(ctx: IssueCtx, kind: 'labels' | 'assignees', held: string[], chosen: string[]): Promise<Answer | null> {
  const add = chosen.filter((id) => !held.includes(id));
  const remove = held.filter((id) => !chosen.includes(id));
  if (!add.length && !remove.length) return null;
  return run(ctx, { kind, issueId: ctx.head.id, add, remove });
}

export const setMilestone = (ctx: IssueCtx, milestone: Milestone | null): Promise<Answer> => run(ctx, { kind: 'milestone', issueId: ctx.head.id, ...(milestone && { milestoneId: milestone.id }) });

export const lock = (ctx: IssueCtx, reason: string | null): Promise<Answer> => run(ctx, { kind: 'lock', issueId: ctx.head.id, ...(reason && { reason }) });

export const unlock = (ctx: IssueCtx): Promise<Answer> => run(ctx, { kind: 'unlock', issueId: ctx.head.id });

export const pin = (ctx: IssueCtx, pinned: boolean): Promise<Answer> => run(ctx, { kind: pinned ? 'unpin' : 'pin', issueId: ctx.head.id });

/** The issue is deleted from GitHub, after asking; the list is shown again. */
export async function deleteIssue(ctx: IssueCtx): Promise<Answer | null> {
  if (!(await confirmDestructive(deleteIssueText(ctx.number, 'GitHub')))) return null;
  const answer = await change(ctx.ctl, ctx.path, { kind: 'delete', issueId: ctx.head.id, confirmed: true });
  if (answer.ok) {
    ctx.ctl.repoData(ctx.path).details.delete(ctx.number);
    ctx.ctl.go(ctx.path, { kind: 'list' });
  }
  return answer;
}
