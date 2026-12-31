// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the page of an open merge request does to it, one function for each thing a button or a menu offers: each is a
// change to GitLab (mr-controller.ts, change) and then the page read again. They answer { ok } or { error }, so what
// asked can show the error where it was asked.
import { mergeAllowed } from '../../agent-profiles/landing-guard';
import { confirmDestructive } from '../../../ui/form-dialog';
import { ask } from './api';
import type { MrsController } from './controller';
import { changeMr } from './mr-controller';
import type { Answer, Approvals, Label, Milestone, MrDetail, MrHead, OverviewAnswer, Person } from './model';

/** What an action of the open merge request's page works on. */
export interface MrCtx {
  ctl: MrsController;
  iid: number;
  detail: MrDetail;
  head: MrHead;
}

const run = (ctx: MrCtx, params: Record<string, unknown>): Promise<Answer> => changeMr(ctx.ctl, ctx.iid, params);

/** The text being edited is shown again as it was: the edit is over. */
function endEdit(ctx: MrCtx): void {
  ctx.detail.editing = null;
  ctx.ctl.bump();
}

export async function saveTitle(ctx: MrCtx, title: string): Promise<Answer> {
  const answer = await run(ctx, { kind: 'title', title });
  if (answer.ok) endEdit(ctx);
  return answer;
}

export async function saveDescription(ctx: MrCtx, description: string): Promise<Answer> {
  const answer = await run(ctx, { kind: 'description', description });
  if (answer.ok) endEdit(ctx);
  return answer;
}

export async function saveNote(ctx: MrCtx, noteId: number, body: string): Promise<Answer> {
  const answer = await run(ctx, { kind: 'note-edit', noteId, body });
  if (answer.ok) endEdit(ctx);
  return answer;
}

export async function deleteNote(ctx: MrCtx, noteId: number): Promise<Answer | null> {
  if (!(await confirmDestructive('Delete this comment? It cannot be undone.'))) return null;
  return run(ctx, { kind: 'note-delete', noteId, confirmed: true });
}

/** A comment, and with `then` the merge request closed or reopened at the same time. */
export async function comment(ctx: MrCtx, text: string, then: 'close' | 'reopen' | null = null): Promise<Answer> {
  if (text.trim()) {
    const added = await run(ctx, { kind: 'comment', body: text });
    if (!added.ok || !then) return added;
  }
  if (then) return run(ctx, { kind: then });
  return { error: 'Write something first.' };
}

export async function reply(ctx: MrCtx, discussionId: string, body: string): Promise<Answer> {
  const answer = await run(ctx, { kind: 'reply', discussionId, body });
  if (answer.ok) endEdit(ctx);
  return answer;
}

export const setResolved = (ctx: MrCtx, discussionId: string, resolved: boolean): Promise<Answer> => run(ctx, { kind: resolved ? 'resolve' : 'unresolve', discussionId });

export const toggleDraft = (ctx: MrCtx): Promise<Answer> => run(ctx, { kind: 'draft', title: ctx.head.title, draft: !ctx.head.draft });

/** The approval is for the commit the page was read at, so a later push is not approved unseen. */
export const approve = (ctx: MrCtx): Promise<Answer> => run(ctx, { kind: 'approve', ...(ctx.head.sha && { sha: ctx.head.sha }) });

export const unapprove = (ctx: MrCtx): Promise<Answer> => run(ctx, { kind: 'unapprove' });

export const close = (ctx: MrCtx): Promise<Answer> => run(ctx, { kind: 'close' });

export const reopen = (ctx: MrCtx): Promise<Answer> => run(ctx, { kind: 'reopen' });

export const rebase = (ctx: MrCtx): Promise<Answer> => run(ctx, { kind: 'rebase' });

/** How a merge is made: squashing, taking the source branch away, waiting for the pipeline. */
export interface MergeOptions {
  squash: boolean;
  removeSourceBranch: boolean;
  whenPipelineSucceeds: boolean;
}

/** The merge, for the commit the page was read at: GitLab refuses it when new commits came since. */
export async function merge(ctx: MrCtx, options: MergeOptions): Promise<Answer> {
  // A review the project asks before landing.
  const { project, path, remote } = ctx.ctl;
  const readHead = async (): Promise<unknown> => (await ask<OverviewAnswer>('getGitlabMergeRequest', project.id, path, { remote, iid: ctx.iid, part: 'overview' })).head?.sha;
  const landing = await mergeAllowed(project.id, path, ctx.head.sha, readHead);
  if ('refused' in landing) return { ok: false, error: landing.refused };
  return run(ctx, { kind: 'merge', ...options, ...(landing.commit && { sha: landing.commit }) });
}

export const setPeople = (ctx: MrCtx, kind: 'assignees' | 'reviewers', people: Person[]): Promise<Answer> => run(ctx, { kind, userIds: people.map((person) => person.id) });

/** The labels the page holds, made what was chosen: only what changed is sent. */
export async function setLabels(ctx: MrCtx, held: Label[], chosen: Label[]): Promise<Answer | null> {
  const names = (labels: Label[]): string[] => labels.map((label) => label.name);
  const add = names(chosen).filter((name) => !names(held).includes(name));
  const remove = names(held).filter((name) => !names(chosen).includes(name));
  if (!add.length && !remove.length) return null;
  return run(ctx, { kind: 'labels', add, remove });
}

export const setMilestone = (ctx: MrCtx, milestone: Milestone | null): Promise<Answer> => run(ctx, { kind: 'milestone', milestoneId: milestone?.id ?? 0 });

/** Whether the signed-in user may approve: GitLab says so, and the merge request is open. */
export const canApprove = (head: MrHead, approvals: Approvals | null): boolean => head.state === 'opened' && approvals?.userCanApprove === true && !approvals.userHasApproved;
