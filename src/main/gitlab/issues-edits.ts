// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// issues-edits.ts — what the GitLab Issues view changes: a new issue; the title and the description; closing and
// reopening; notes, their edits and deletions; reactions (award emoji); labels, assignees, milestone, due date;
// the confidential mark and the lock of the discussion; deleting an issue.
//
// Each change is one `kind` from KINDS, which names the fields it takes, the check of each field and the REST
// request it makes, as the GitHub Issues view's issue-edits.ts does. The texts travel as the JSON body on stdin:
// glab's arguments are only the endpoint, which holds nothing but validated numbers.

import { checkChangeParams, isBody, isBool, isText, isTitle, listOf } from '../pull-request-edits';
import { rest } from './api';
import type { Method } from './api';
import { projectEndpoint } from './api';
import { NOT_FOUND, badRequest, summary, targetFor } from './issues-common';
import type { Failure } from './issues-common';
import { forgetViewers } from './issues-viewer';
import { fieldsIn } from '../../common/unknown-values';

type Check = (value: unknown) => boolean;

const isNumber: Check = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 2_000_000_000;
const isId: Check = (value) => typeof value === 'string' && /^\d{1,12}$/.test(value);
const isLabel: Check = (value) => typeof value === 'string' && value.trim() !== '' && value.length <= 255 && !/[,\p{Cc}]/u.test(value);
const isEmojiName: Check = (value) => typeof value === 'string' && /^[a-z0-9_+-]{1,60}$/i.test(value);
const isDate: Check = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
const ids = listOf(isId);

/** The fields of a change, once checkChangeParams has accepted them. */
interface Fields {
  number: number;
  noteId?: number;
  awardId?: number;
  title: string;
  body?: string;
  labels?: string[];
  add: string[];
  remove: string[];
  assigneeIds?: string[];
  milestoneId?: string;
  dueDate?: string;
  confidential?: boolean;
  name: string;
  confirmed: boolean;
}

/** One kind of change (see KINDS). */
interface Kind {
  fields: Record<string, Check>;
  optional?: string[];
  check?: (p: Fields) => string | null;
  method: Method;
  /** The endpoint, below the project's own. */
  endpoint: (p: Fields) => string;
  body?: (p: Fields) => Record<string, unknown>;
  done: (p: Fields) => string;
}

const issue = (p: Fields): string => `/issues/${p.number}`;
const note = (p: Fields): string => `/issues/${p.number}/notes/${p.noteId}`;
const awards = (p: Fields): string => `${p.noteId ? note(p) : issue(p)}/award_emoji`;
const numbers = (values: string[] = []): number[] => values.map(Number);
const nothingToChange = (p: Fields): string | null => (p.add.length || p.remove.length ? null : 'Nothing to change.');

/** A change to the issue itself: a PUT of the fields it changes. */
const update = (fields: Record<string, Check>, body: (p: Fields) => Record<string, unknown>, done: (p: Fields) => string, optional?: string[]): Kind => ({
  fields: { number: isNumber, ...fields },
  ...(optional && { optional }),
  method: 'PUT',
  endpoint: issue,
  body,
  done,
});

/**
 * Each kind: `fields` (name → check), `optional` field names, the request (`method`, `endpoint`, `body`) and `done`,
 * the sentence shown afterwards.
 */
const KINDS: Record<string, Kind> = {
  create: {
    fields: { title: isTitle, body: isBody, labels: listOf(isLabel), assigneeIds: ids, milestoneId: isId, confidential: isBool, dueDate: isDate },
    optional: ['body', 'labels', 'assigneeIds', 'milestoneId', 'confidential', 'dueDate'],
    method: 'POST',
    endpoint: () => '/issues',
    body: (p) => ({
      title: p.title.trim(),
      description: p.body ?? '',
      labels: (p.labels ?? []).join(','),
      assignee_ids: numbers(p.assigneeIds),
      ...(p.milestoneId && { milestone_id: Number(p.milestoneId) }),
      ...(p.confidential && { confidential: true }),
      ...(p.dueDate && { due_date: p.dueDate }),
    }),
    done: () => 'Issue created.',
  },
  title: update(
    { title: isTitle },
    (p) => ({ title: p.title.trim() }),
    () => 'Title saved.',
  ),
  body: update(
    { body: isBody },
    (p) => ({ description: p.body }),
    () => 'Description saved.',
  ),
  close: update(
    {},
    () => ({ state_event: 'close' }),
    () => 'Issue closed.',
  ),
  reopen: update(
    {},
    () => ({ state_event: 'reopen' }),
    () => 'Issue reopened.',
  ),
  labels: {
    ...update(
      { add: listOf(isLabel), remove: listOf(isLabel) },
      (p) => ({ add_labels: p.add.join(','), remove_labels: p.remove.join(',') }),
      () => 'Labels saved.',
    ),
    check: nothingToChange,
  },
  assignees: update(
    { assigneeIds: ids },
    (p) => ({ assignee_ids: numbers(p.assigneeIds) }),
    () => 'Assignees saved.',
  ),
  // No milestoneId takes the milestone away (GitLab: 0).
  milestone: update(
    { milestoneId: isId },
    (p) => ({ milestone_id: p.milestoneId ? Number(p.milestoneId) : 0 }),
    (p) => (p.milestoneId ? 'Milestone saved.' : 'Milestone removed.'),
    ['milestoneId'],
  ),
  'due-date': update(
    { dueDate: isDate },
    (p) => ({ due_date: p.dueDate ?? null }),
    (p) => (p.dueDate ? 'Due date saved.' : 'Due date removed.'),
    ['dueDate'],
  ),
  confidential: update(
    { confidential: isBool },
    (p) => ({ confidential: p.confidential }),
    (p) => (p.confidential ? 'Issue made confidential.' : 'Issue made public.'),
  ),
  lock: update(
    {},
    () => ({ discussion_locked: true }),
    () => 'Discussion locked.',
  ),
  unlock: update(
    {},
    () => ({ discussion_locked: false }),
    () => 'Discussion unlocked.',
  ),
  comment: { fields: { number: isNumber, body: isText }, method: 'POST', endpoint: (p) => `${issue(p)}/notes`, body: (p) => ({ body: p.body }), done: () => 'Comment added.' },
  'comment-edit': { fields: { number: isNumber, noteId: isNumber, body: isText }, method: 'PUT', endpoint: note, body: (p) => ({ body: p.body }), done: () => 'Comment saved.' },
  'comment-delete': { fields: { number: isNumber, noteId: isNumber }, method: 'DELETE', endpoint: note, done: () => 'Comment deleted.' },
  react: { fields: { number: isNumber, noteId: isNumber, name: isEmojiName }, optional: ['noteId'], method: 'POST', endpoint: awards, body: (p) => ({ name: p.name }), done: () => '' },
  unreact: { fields: { number: isNumber, noteId: isNumber, awardId: isNumber }, optional: ['noteId'], method: 'DELETE', endpoint: (p) => `${awards(p)}/${p.awardId}`, done: () => '' },
  delete: {
    // Deleting cannot be undone: the caller says it was asked.
    fields: { number: isNumber, confirmed: isBool },
    check: (p) => (p.confirmed ? null : 'Deleting an issue needs confirming.'),
    method: 'DELETE',
    endpoint: issue,
    done: () => 'Issue deleted.',
  },
};

export function checkParams(params: unknown) {
  return checkChangeParams<Kind, Fields>(KINDS, params, 'Unknown issue change');
}

/** GitLab's refusals worth putting in plainer words; the rest are shown as GitLab words them. */
function editFailure(failure: Failure): Failure {
  if (failure.code === 'not-found') return { ...NOT_FOUND, error: 'GitLab no longer has it: it may have been deleted meanwhile. Refresh to see the issue as it is now.' };
  if (failure.code === 'forbidden') {
    // The account's role may have changed since it was read: it is read again.
    forgetViewers();
    return { ...failure, error: 'GitLab did not allow this: your role in the project may not cover it.' };
  }
  return failure;
}

/** One change to an issue on GitLab: { ok, message, result } or { error, code }; `result` is what GitLab answered. */
export async function edit(dir: string, params: unknown = {}) {
  const checked = checkParams(params);
  if ('error' in checked) return badRequest(checked.error);
  const { spec, fields } = checked;
  const input = fieldsIn(params);
  const { target, failure } = await targetFor(dir, typeof input.remote === 'string' && input.remote ? input.remote : null);
  if (failure) return failure;
  const answer = await rest(target, spec.method, projectEndpoint(target, spec.endpoint(fields)), spec.body ? { body: spec.body(fields) } : {});
  if ('error' in answer) return { ...editFailure(answer), ...summary(target) };
  return { ok: true as const, kind: input.kind, message: spec.done(fields), result: answer.json };
}
