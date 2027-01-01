// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done to a merge request, its notes and its threads, asked in the phone app's words.
import { mergeAdvice, mrActions, MR_ACTION_COPY, mrEditParams, type MrAction } from '@axiboard/shared/gitlab-model';
import { titleProblem } from '@axiboard/shared/pulls-detail-model';
import type { MergeRequestHead, MrApprovals, MrNote } from '@axiboard/shared/remote/dto-gitlab';
import { menu, written, type MenuEntry } from '../forges/dialogs';
import { withRemote } from '../forges/repo';
import { landingAllowed } from '../landing/guard';
import { editMr, gitlabAnswer, type GitlabContext } from './gitlab-data';
import type { MrEntry } from './mr-entries';
import { editPeople, editLabels, editMilestone } from './mr-sides';

export interface MrContext extends GitlabContext {
  readonly head: MergeRequestHead;
  readonly approvals: MrApprovals | null;
}

/** A merge, where a review the project asks before landing allows it. */
async function merge(context: MrContext, params: Record<string, unknown>): Promise<void> {
  const { head, link, ref } = context;
  const readHead = async (): Promise<unknown> => {
    const answer = gitlabAnswer(await link.request('get-gitlab-merge-request', ref.projectId, ref.folder, withRemote(ref, { iid: head.iid, part: 'overview' })));
    return 'head' in answer ? answer.head.sha : undefined;
  };
  const sha = await landingAllowed(context, { projectId: ref.projectId, folder: ref.folder, commit: head.sha }, readHead);
  if (sha !== null) await editMr(context, sha ? { ...params, sha } : params);
}

async function act(context: MrContext, action: MrAction): Promise<void> {
  const { head, dialogs } = context;
  const copy = MR_ACTION_COPY[action];
  const text = `!${head.iid} ${head.title}\n${head.sourceBranch} → ${head.targetBranch}\n\n${copy.text}`;
  if (!(await dialogs.confirm({ title: copy.title, text, yes: copy.confirm, danger: true }))) return;
  const params = mrEditParams(action, head);
  if (params['kind'] === 'merge') await merge(context, params);
  else await editMr(context, params);
}

/** Merge, or while its pipeline runs only the wait for it, as on the phone; why not, when it cannot be merged. */
function mergeEntries(context: MrContext): MenuEntry[] {
  if (context.head.state !== 'opened') return [];
  const { allowed, reason, auto } = mergeAdvice(context.head);
  const run = (action: MrAction) => () => (allowed ? act(context, action) : context.dialogs.notice(String(reason), 'error'));
  if (auto) return [{ title: 'Merge when the pipeline succeeds', run: run('merge-auto') }];
  return [{ title: 'Merge', ...(reason ? { detail: reason } : {}), run: run('merge') }];
}

export async function commentMr(context: MrContext): Promise<void> {
  // Asked before any text: what is written while a change runs would be dropped.
  if (!context.change.ready()) return;
  const body = await written(context.dialogs, `Comment on !${context.head.iid}`);
  if (body !== null) await editMr(context, { kind: 'comment', iid: context.head.iid, body });
}

async function retitle(context: MrContext): Promise<void> {
  if (!context.change.ready()) return;
  const { dialogs, head } = context;
  const title = await dialogs.prompt({ title: 'Edit title', initial: head.title });
  if (title === null || title.trim() === head.title) return;
  const problem = titleProblem(title);
  if (problem) {
    dialogs.notice(problem, 'error');
    return;
  }
  await editMr(context, { kind: 'title', iid: head.iid, title: title.trim() });
}

async function describe(context: MrContext): Promise<void> {
  if (!context.change.ready()) return;
  const description = await context.dialogs.prompt({ title: 'Edit description', initial: context.head.description, multiline: true });
  if (description !== null) await editMr(context, { kind: 'description', iid: context.head.iid, description });
}

export function mrMenu(context: MrContext): Promise<void> {
  const { head, approvals } = context;
  const states = mrActions(head, approvals).map((action) => ({ title: MR_ACTION_COPY[action].title, run: () => act(context, action) }));
  return menu(context.dialogs, `Merge request !${head.iid}`, [
    ...mergeEntries(context),
    { title: 'Comment', run: () => commentMr(context) },
    ...states,
    { title: 'Edit title', run: () => retitle(context) },
    { title: 'Edit description', run: () => describe(context) },
    { title: 'Assignees…', run: () => editPeople(context, 'assignees') },
    { title: 'Reviewers…', run: () => editPeople(context, 'reviewers') },
    { title: 'Labels…', run: () => editLabels(context) },
    { title: 'Milestone…', run: () => editMilestone(context) },
    { title: 'Copy link', run: () => context.copy(head.url) },
  ]);
}

async function reply(context: MrContext, discussionId: string): Promise<void> {
  if (!context.change.ready()) return;
  const body = await written(context.dialogs, 'Reply');
  if (body !== null) await editMr(context, { kind: 'reply', iid: context.head.iid, discussionId, body });
}

async function editNote(context: MrContext, note: MrNote): Promise<void> {
  if (!context.change.ready()) return;
  const body = await context.dialogs.prompt({ title: 'Edit comment', initial: note.body, multiline: true });
  if (body !== null) await editMr(context, { kind: 'note-edit', iid: context.head.iid, noteId: note.id, body });
}

async function deleteNote(context: MrContext, note: MrNote): Promise<void> {
  const text = `The comment by ${note.author.name} is deleted on GitLab. It cannot be brought back.`;
  if (await context.dialogs.confirm({ title: 'Delete comment', text, yes: 'Delete', danger: true })) await editMr(context, { kind: 'note-delete', iid: context.head.iid, noteId: note.id, confirmed: true });
}

const noteEntries = (context: MrContext, note: MrNote): (MenuEntry | false)[] => [note.mine && { title: `Edit ${note.author.name}'s comment`, run: () => editNote(context, note) }, note.mine && { title: `Delete ${note.author.name}'s comment…`, run: () => deleteNote(context, note) }];

/** What Enter offers on an entry of the overview. */
export function entryMenu(context: MrContext, entry: MrEntry): Promise<void> {
  const { thread, discussionId, note } = entry;
  const { iid } = context.head;
  const resolve = thread?.resolvable && discussionId ? [{ title: thread.resolved ? 'Unresolve thread' : 'Resolve thread', run: () => editMr(context, { kind: thread.resolved ? 'unresolve' : 'resolve', iid, discussionId }) }] : [];
  return menu(context.dialogs, entry.row.title, [!!discussionId && { title: 'Reply', run: () => reply(context, discussionId) }, ...resolve, ...(thread ? thread.notes.flatMap((one) => noteEntries(context, one)) : []), ...(note ? noteEntries(context, note) : []), { title: 'Comment', run: () => commentMr(context) }]);
}
