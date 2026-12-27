// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// merge-request-edits.ts — what the Merge Requests view changes on GitLab: comments, replies, resolving threads, edits
// and deletions of notes; the title, the description and the draft mark; closing and reopening; approving; merging
// and rebasing; the assignees, reviewers, labels and milestone; and a new merge request.
//
// Each change is one `kind` from KINDS, which names the fields it takes, the check of each field and the REST
// request it makes (as pull-request-edits.ts does for GitHub). Texts travel only inside the JSON body on stdin:
// glab's arguments are always the same fixed words, and a path holds nothing but checked numbers and ids.

import { projectEndpoint, rest } from './api';
import type { Method } from './api';
import { targetFor } from './mr-target';
import { checkChangeParams, isBody, isBool, isBranchName, isText, isTitle, listOf } from '../pull-request-edits';
import type { GlabError } from './glab';
import { dig, num, str } from '../gql-read';
import { fieldsIn, isWhole } from '../../common/unknown-values';

/** The fields of a change, once checkChangeParams has accepted them. */
interface Fields {
  iid: number;
  body: string;
  discussionId: string;
  noteId: number;
  confirmed: boolean;
  title: string;
  description: string;
  draft: boolean;
  sha: string;
  squash?: boolean;
  removeSourceBranch?: boolean;
  whenPipelineSucceeds?: boolean;
  squashMessage?: string;
  mergeMessage?: string;
  skipCi?: boolean;
  userIds: number[];
  add: string[];
  remove: string[];
  milestoneId?: number;
  sourceBranch: string;
  targetBranch: string;
  labels?: string[];
  assigneeIds?: number[];
  reviewerIds?: number[];
}

interface Request {
  method: Method;
  /** After `projects/<project>`. */
  path: string;
  body?: Record<string, unknown>;
}

/** One kind of change (see KINDS). */
interface Kind {
  fields: Record<string, (v: unknown) => boolean>;
  optional?: string[];
  check?: (p: Fields) => string | null;
  request: (p: Fields) => Request;
  done: (p: Fields, answer: unknown) => string;
  /** What the view needs from the answer (a new merge request's number), or nothing. */
  result?: (answer: unknown) => unknown;
}

const isId = (v: unknown): boolean => isWhole(v) && Number.isSafeInteger(v) && v > 0;
const isIdOrZero = (v: unknown): boolean => isWhole(v) && Number.isSafeInteger(v) && v >= 0;
const isSha = (v: unknown): boolean => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);
const isDiscussion = (v: unknown): boolean => typeof v === 'string' && /^[0-9a-f]{8,64}$/i.test(v);
const isLabel = (v: unknown): boolean => typeof v === 'string' && v.length > 0 && v.length <= 255 && !/[,\r\n]/.test(v);
const ids = listOf(isId);
const labelList = listOf(isLabel);

const mr = (p: Fields, tail = ''): string => `/merge_requests/${p.iid}${tail}`;
const update = (p: Fields, body: Record<string, unknown>): Request => ({ method: 'PUT', path: mr(p), body });
/** GitLab takes 0 for "nobody": the ids to set, or 0 when there are none. */
const idsOrZero = (list: number[]): number[] => (list.length ? list : [0]);

/** The title with or without the draft mark GitLab reads (`Draft:`, and the older `[Draft]`, `(Draft)` and `WIP:`). */
export function withDraft(title: string, draft: boolean): string {
  const bare = title.replace(/^\s*(?:\[draft]|\(draft\)|draft:|\[wip]|wip:)\s*/i, '');
  return draft ? `Draft: ${bare}` : bare;
}

const NEEDS_CHANGE = 'Nothing to change.';
const isMerged = (answer: unknown): boolean => dig(answer, 'state') === 'merged';

const MERGE_OPTIONAL = ['squash', 'removeSourceBranch', 'whenPipelineSucceeds', 'sha', 'squashMessage', 'mergeMessage'];

/**
 * Each kind: `fields` (name → check), `optional` field names, the `request` it makes and `done`, the sentence shown
 * afterwards ('' shows nothing).
 */
const KINDS: Record<string, Kind> = {
  comment: {
    fields: { iid: isId, body: isText },
    request: (p) => ({ method: 'POST', path: mr(p, '/notes'), body: { body: p.body } }),
    done: () => 'Comment added.',
  },
  reply: {
    fields: { iid: isId, discussionId: isDiscussion, body: isText },
    request: (p) => ({ method: 'POST', path: mr(p, `/discussions/${p.discussionId}/notes`), body: { body: p.body } }),
    done: () => 'Reply added.',
  },
  resolve: {
    fields: { iid: isId, discussionId: isDiscussion },
    request: (p) => ({ method: 'PUT', path: mr(p, `/discussions/${p.discussionId}`), body: { resolved: true } }),
    done: () => 'Thread resolved.',
  },
  unresolve: {
    fields: { iid: isId, discussionId: isDiscussion },
    request: (p) => ({ method: 'PUT', path: mr(p, `/discussions/${p.discussionId}`), body: { resolved: false } }),
    done: () => 'Thread reopened.',
  },
  'note-edit': {
    fields: { iid: isId, noteId: isId, body: isText },
    request: (p) => ({ method: 'PUT', path: mr(p, `/notes/${p.noteId}`), body: { body: p.body } }),
    done: () => 'Comment saved.',
  },
  'note-delete': {
    // Deleting cannot be undone: the caller says it was asked.
    fields: { iid: isId, noteId: isId, confirmed: isBool },
    check: (p) => (p.confirmed ? null : 'Deleting a comment needs confirming.'),
    request: (p) => ({ method: 'DELETE', path: mr(p, `/notes/${p.noteId}`) }),
    done: () => 'Comment deleted.',
  },
  title: {
    fields: { iid: isId, title: isTitle },
    request: (p) => update(p, { title: p.title.trim() }),
    done: () => 'Title saved.',
  },
  description: {
    fields: { iid: isId, description: isBody },
    request: (p) => update(p, { description: p.description }),
    done: () => 'Description saved.',
  },
  draft: {
    // GitLab keeps the draft mark in the title: `title` is the one the page shows now.
    fields: { iid: isId, title: isTitle, draft: isBool },
    request: (p) => update(p, { title: withDraft(p.title.trim(), p.draft) }),
    done: (p) => (p.draft ? 'Marked as a draft.' : 'Marked as ready.'),
  },
  close: {
    fields: { iid: isId },
    request: (p) => update(p, { state_event: 'close' }),
    done: () => 'Merge request closed.',
  },
  reopen: {
    fields: { iid: isId },
    request: (p) => update(p, { state_event: 'reopen' }),
    done: () => 'Merge request reopened.',
  },
  approve: {
    // The sha makes the approval count only for the commit that was read.
    fields: { iid: isId, sha: isSha },
    optional: ['sha'],
    request: (p) => ({ method: 'POST', path: mr(p, '/approve'), body: p.sha ? { sha: p.sha } : {} }),
    done: () => 'Approved.',
  },
  unapprove: {
    fields: { iid: isId },
    request: (p) => ({ method: 'POST', path: mr(p, '/unapprove'), body: {} }),
    done: () => 'Approval taken back.',
  },
  merge: {
    fields: { iid: isId, squash: isBool, removeSourceBranch: isBool, whenPipelineSucceeds: isBool, sha: isSha, squashMessage: isBody, mergeMessage: isBody },
    optional: MERGE_OPTIONAL,
    request: (p) => ({ method: 'PUT', path: mr(p, '/merge'), body: mergeBody(p) }),
    done: (p, answer) => (p.whenPipelineSucceeds && !isMerged(answer) ? 'It will be merged when the pipeline succeeds.' : 'Merged.'),
  },
  rebase: {
    fields: { iid: isId, skipCi: isBool },
    optional: ['skipCi'],
    request: (p) => ({ method: 'PUT', path: mr(p, '/rebase'), body: p.skipCi ? { skip_ci: true } : {} }),
    done: () => 'The branch is being rebased.',
  },
  assignees: {
    fields: { iid: isId, userIds: ids },
    request: (p) => update(p, { assignee_ids: idsOrZero(p.userIds) }),
    done: () => 'Assignees saved.',
  },
  reviewers: {
    fields: { iid: isId, userIds: ids },
    request: (p) => update(p, { reviewer_ids: idsOrZero(p.userIds) }),
    done: () => 'Reviewers saved.',
  },
  labels: {
    fields: { iid: isId, add: labelList, remove: labelList },
    check: (p) => (p.add.length || p.remove.length ? null : NEEDS_CHANGE),
    request: (p) => update(p, { add_labels: p.add.join(','), remove_labels: p.remove.join(',') }),
    done: () => 'Labels saved.',
  },
  milestone: {
    // 0 takes the milestone away.
    fields: { iid: isId, milestoneId: isIdOrZero },
    request: (p) => update(p, { milestone_id: p.milestoneId }),
    done: (p) => (p.milestoneId ? 'Milestone saved.' : 'Milestone removed.'),
  },
  create: {
    fields: {
      sourceBranch: isBranchName,
      targetBranch: isBranchName,
      title: isTitle,
      description: isBody,
      draft: isBool,
      labels: labelList,
      assigneeIds: ids,
      reviewerIds: ids,
      milestoneId: isId,
      removeSourceBranch: isBool,
      squash: isBool,
    },
    optional: ['description', 'draft', 'labels', 'assigneeIds', 'reviewerIds', 'milestoneId', 'removeSourceBranch', 'squash'],
    check: (p) => (p.sourceBranch === p.targetBranch ? 'The source and the target branch must differ.' : null),
    request: (p) => ({ method: 'POST', path: '/merge_requests', body: createBody(p) }),
    done: () => 'Merge request created.',
    result: (answer) => ({ iid: num(dig(answer, 'iid')), url: str(dig(answer, 'web_url')) }),
  },
};

function mergeBody(p: Fields): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (p.squash !== undefined) body.squash = p.squash;
  if (p.removeSourceBranch !== undefined) body.should_remove_source_branch = p.removeSourceBranch;
  // GitLab renamed the first to the second: each version reads the one it knows.
  if (p.whenPipelineSucceeds) Object.assign(body, { merge_when_pipeline_succeeds: true, auto_merge: true });
  if (p.sha) body.sha = p.sha;
  if (p.squashMessage) body.squash_commit_message = p.squashMessage;
  if (p.mergeMessage) body.merge_commit_message = p.mergeMessage;
  return body;
}

/** The pickers' choices of a new merge request, each only when something was chosen. */
function chosenFields(p: Fields): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (p.labels?.length) body.labels = p.labels.join(',');
  if (p.assigneeIds?.length) body.assignee_ids = p.assigneeIds;
  if (p.reviewerIds?.length) body.reviewer_ids = p.reviewerIds;
  if (p.milestoneId) body.milestone_id = p.milestoneId;
  return body;
}

function createBody(p: Fields): Record<string, unknown> {
  const title = p.title.trim();
  const body: Record<string, unknown> = { source_branch: p.sourceBranch, target_branch: p.targetBranch, title: p.draft ? withDraft(title, true) : title, ...chosenFields(p) };
  if (p.description) body.description = p.description;
  if (p.removeSourceBranch !== undefined) body.remove_source_branch = p.removeSourceBranch;
  if (p.squash !== undefined) body.squash = p.squash;
  return body;
}

export function checkParams(params: unknown) {
  return checkChangeParams<Kind, Fields>(KINDS, params, 'Unknown merge request change');
}

const REFUSALS: [test: RegExp, error: string, code: string][] = [
  [/HTTP 405|Method Not Allowed/i, 'GitLab cannot do that right now. For a merge, the merge box says what is missing (pipeline, approvals, threads, conflicts): refresh and look.', 'not-allowed'],
  [/HTTP 406|cannot be merged/i, 'The branch cannot be merged: it has conflicts. Rebase it or resolve them first.', 'conflict'],
  [/HTTP 409|SHA does not match/i, 'New commits reached the branch since it was read. Look at them, then try again.', 'stale'],
];

/** GitLab's refusals worth putting in plainer words; the rest are shown as glab words them. */
function editFailure(failure: GlabError): GlabError | { error: string; code: string } {
  const refusal = REFUSALS.find(([test]) => test.test(failure.error));
  return refusal ? { error: refusal[1], code: refusal[2] } : failure;
}

/** One change to a merge request on GitLab: { ok, kind, message, result } or { error, code }. */
export async function edit(dir: string, params: unknown = {}) {
  const checked = checkParams(params);
  if ('error' in checked) return { error: checked.error, code: 'bad-request' };
  const { spec, fields } = checked;
  const input = fieldsIn(params);
  const found = await targetFor(dir, typeof input.remote === 'string' ? input.remote : null);
  if (found.failure) return found.failure;
  const request = spec.request(fields);
  const answer = await rest(found.target, request.method, projectEndpoint(found.target, request.path), request.body === undefined ? {} : { body: request.body });
  if ('error' in answer) return editFailure(answer);
  const result = spec.result ? spec.result(answer.json) : null;
  return { ok: true as const, kind: input.kind, message: spec.done(fields, answer.json), result };
}
