// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// issue-edits.ts — what the Issues view changes on GitHub: a new issue; the title and the description;
// closing (as completed or as not planned) and reopening; comments, their edits, deletions and hiding;
// reactions; labels, assignees and the milestone; locking and pinning; deleting an issue.
//
// Each change is one `kind` from KINDS, which names the fields it takes, the check of each field and the
// GraphQL mutation it runs, as pull-request-edits.ts does; the comments' and reactions' kinds are that file's
// own. The texts (titles, bodies, logins) travel only as GraphQL variables on stdin: gh's arguments are always
// the same fixed words.

import { SHARED_KINDS, checkChangeParams, isBody, isBool, isNodeId, isText, isTitle, listOf, oneOf } from './pull-request-edits';
import * as pr from './pull-requests';
import { fieldsOf } from '../common/unknown-values';

export const CLOSE_REASONS = ['COMPLETED', 'NOT_PLANNED'];
export const LOCK_REASONS = ['OFF_TOPIC', 'RESOLVED', 'SPAM', 'TOO_HEATED'];

/** The fields of a change, once checkChangeParams has accepted them. */
interface Fields {
  /** A comment's kind and id: what the comments' changes read. */
  type: string;
  id: string;
  repositoryId: string;
  issueId: string;
  title: string;
  body: string;
  labelIds?: string[];
  assigneeIds?: string[];
  milestoneId?: string;
  reason?: string;
  add: string[];
  remove: string[];
  confirmed: boolean;
}

/** One kind of change (see KINDS). */
interface Kind {
  fields: Record<string, (v: unknown) => boolean>;
  optional?: string[];
  check?: (p: Fields) => string | null;
  mutation: string | ((p: Fields) => string);
  variables?: (p: Fields) => Record<string, unknown>;
  done: (p: Fields) => string;
}

/** The mutation that adds and removes the ids it is given, each only when there are some. */
const changeIds = (add: string, remove: string, subject: string, ids: string): string => `mutation($issueId: ID!, $add: [ID!]!, $remove: [ID!]!, $adding: Boolean!, $removing: Boolean!) {
  added: ${add}(input: { ${subject}: $issueId, ${ids}: $add }) @include(if: $adding) { clientMutationId }
  removed: ${remove}(input: { ${subject}: $issueId, ${ids}: $remove }) @include(if: $removing) { clientMutationId }
}`;

const idsVariables = (p: Fields): Record<string, unknown> => ({
  issueId: p.issueId,
  add: p.add,
  remove: p.remove,
  adding: p.add.length > 0,
  removing: p.remove.length > 0,
});

const nothingToChange = (p: Fields): string | null => (p.add.length || p.remove.length ? null : 'Nothing to change.');

const issueUpdate = (field: string, type: string): string => `mutation($issueId: ID!, $${field}: ${type}) { updateIssue(input: { id: $issueId, ${field}: $${field} }) { issue { id } } }`;

/**
 * Each kind: `fields` (name → check), `optional` field names, the `mutation` and its `variables` (the fields
 * as they are when left out). `done` is the sentence shown afterwards ('' shows nothing).
 */
export const KINDS: Record<string, Kind> = {
  create: {
    fields: { repositoryId: isNodeId, title: isTitle, body: isBody, labelIds: listOf(isNodeId), assigneeIds: listOf(isNodeId), milestoneId: isNodeId },
    optional: ['body', 'labelIds', 'assigneeIds', 'milestoneId'],
    mutation: `mutation($repositoryId: ID!, $title: String!, $body: String, $labelIds: [ID!], $assigneeIds: [ID!], $milestoneId: ID) {
  createIssue(input: { repositoryId: $repositoryId, title: $title, body: $body, labelIds: $labelIds, assigneeIds: $assigneeIds, milestoneId: $milestoneId }) { issue { id number url } }
}`,
    variables: (p) => ({ repositoryId: p.repositoryId, title: p.title.trim(), body: p.body || null, labelIds: p.labelIds || [], assigneeIds: p.assigneeIds || [], milestoneId: p.milestoneId || null }),
    done: () => 'Issue created.',
  },
  title: {
    fields: { issueId: isNodeId, title: isTitle },
    mutation: issueUpdate('title', 'String'),
    variables: (p) => ({ issueId: p.issueId, title: p.title.trim() }),
    done: () => 'Title saved.',
  },
  body: {
    fields: { issueId: isNodeId, body: isBody },
    mutation: issueUpdate('body', 'String'),
    done: () => 'Description saved.',
  },
  milestone: {
    // No milestoneId takes the milestone away.
    fields: { issueId: isNodeId, milestoneId: isNodeId },
    optional: ['milestoneId'],
    mutation: issueUpdate('milestoneId', 'ID'),
    variables: (p) => ({ issueId: p.issueId, milestoneId: p.milestoneId || null }),
    done: (p) => (p.milestoneId ? 'Milestone saved.' : 'Milestone removed.'),
  },
  close: {
    fields: { issueId: isNodeId, reason: oneOf(...CLOSE_REASONS) },
    mutation: 'mutation($issueId: ID!, $reason: IssueClosedStateReason!) { closeIssue(input: { issueId: $issueId, stateReason: $reason }) { issue { id } } }',
    done: (p) => (p.reason === 'NOT_PLANNED' ? 'Issue closed as not planned.' : 'Issue closed.'),
  },
  reopen: {
    fields: { issueId: isNodeId },
    mutation: 'mutation($issueId: ID!) { reopenIssue(input: { issueId: $issueId }) { issue { id } } }',
    done: () => 'Issue reopened.',
  },
  comment: {
    fields: { issueId: isNodeId, body: isText },
    mutation: 'mutation($issueId: ID!, $body: String!) { addComment(input: { subjectId: $issueId, body: $body }) { clientMutationId } }',
    done: () => 'Comment added.',
  },
  'comment-edit': SHARED_KINDS['comment-edit'],
  'comment-delete': SHARED_KINDS['comment-delete'],
  'comment-hide': SHARED_KINDS['comment-hide'],
  'comment-unhide': SHARED_KINDS['comment-unhide'],
  react: SHARED_KINDS.react,
  unreact: SHARED_KINDS.unreact,
  labels: {
    fields: { issueId: isNodeId, add: listOf(isNodeId), remove: listOf(isNodeId) },
    check: nothingToChange,
    mutation: changeIds('addLabelsToLabelable', 'removeLabelsFromLabelable', 'labelableId', 'labelIds'),
    variables: idsVariables,
    done: () => 'Labels saved.',
  },
  assignees: {
    fields: { issueId: isNodeId, add: listOf(isNodeId), remove: listOf(isNodeId) },
    check: nothingToChange,
    mutation: changeIds('addAssigneesToAssignable', 'removeAssigneesFromAssignable', 'assignableId', 'assigneeIds'),
    variables: idsVariables,
    done: () => 'Assignees saved.',
  },
  lock: {
    // GitHub takes a lock without a reason.
    fields: { issueId: isNodeId, reason: oneOf(...LOCK_REASONS) },
    optional: ['reason'],
    mutation: 'mutation($issueId: ID!, $reason: LockReason) { lockLockable(input: { lockableId: $issueId, lockReason: $reason }) { clientMutationId } }',
    variables: (p) => ({ issueId: p.issueId, reason: p.reason || null }),
    done: () => 'Conversation locked.',
  },
  unlock: {
    fields: { issueId: isNodeId },
    mutation: 'mutation($issueId: ID!) { unlockLockable(input: { lockableId: $issueId }) { clientMutationId } }',
    done: () => 'Conversation unlocked.',
  },
  pin: {
    fields: { issueId: isNodeId },
    mutation: 'mutation($issueId: ID!) { pinIssue(input: { issueId: $issueId }) { clientMutationId } }',
    done: () => 'Issue pinned.',
  },
  unpin: {
    fields: { issueId: isNodeId },
    mutation: 'mutation($issueId: ID!) { unpinIssue(input: { issueId: $issueId }) { clientMutationId } }',
    done: () => 'Issue unpinned.',
  },
  delete: {
    // Deleting cannot be undone: the caller says it was asked.
    fields: { issueId: isNodeId, confirmed: isBool },
    check: (p) => (p.confirmed ? null : 'Deleting an issue needs confirming.'),
    mutation: 'mutation($issueId: ID!) { deleteIssue(input: { issueId: $issueId }) { clientMutationId } }',
    variables: (p) => ({ issueId: p.issueId }),
    done: () => 'Issue deleted.',
  },
};

export function checkParams(params: unknown) {
  return checkChangeParams<Kind, Fields>(KINDS, params, 'Unknown issue change');
}

/** GitHub's refusals worth putting in plainer words; the rest are shown as GitHub words them. */
export function editFailure(failure: pr.ErrorResult): pr.ErrorResult {
  const text = failure.error;
  if (/Could not resolve to a node/i.test(text)) {
    return { error: 'GitHub no longer has it: it may have been deleted meanwhile. Refresh to see the issue as it is now.', code: 'not-found' };
  }
  if (/must have admin rights|not permitted to delete/i.test(text)) return { ...failure, error: 'Only a repository admin can delete an issue.' };
  return failure;
}

/** One change to an issue on GitHub: { ok, message, result } or { error, code }; `result` is what the mutation answered. */
export async function edit(dir: string, params: unknown = {}) {
  const checked = checkParams(params);
  if ('error' in checked) return { error: checked.error, code: 'bad-request' };
  const { spec, fields } = checked;
  const input = fieldsOf(params);
  const { target, failure } = await pr.targetFor(dir, typeof input.remote === 'string' ? input.remote : null);
  if (failure) return failure;
  const mutation = typeof spec.mutation === 'function' ? spec.mutation(fields) : spec.mutation;
  const answer = await pr.graphql<Record<string, unknown>>(target, mutation, spec.variables ? spec.variables(fields) : { ...fields }, pr.ACTION_TIMEOUT_MS, { repository: false });
  if (!answer.ok) return editFailure(answer);
  pr.info('[issues]', input.kind, `${target.owner}/${target.repo}`);
  return { ok: true as const, kind: input.kind, message: spec.done(fields), result: answer.data };
}
