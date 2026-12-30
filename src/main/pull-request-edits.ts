// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pull-request-edits.js — what the Pull Requests view changes on GitHub besides
// merging, drafting and closing (those stay in pull-requests.js): the title,
// the description and the base; comments, their edits, deletions and hiding;
// replies to review threads and resolving them; reactions; reviews; updating
// the branch with its base; files marked as viewed; reviewers, assignees and
// labels; and re-running GitHub Actions jobs.
//
// Each change is one `kind` from KINDS, which names the fields it takes, the
// check of each field and the GraphQL mutation it runs. The texts (titles,
// bodies, branch names, logins) travel only as GraphQL variables on stdin:
// gh's arguments are always the same fixed words. The re-runs are REST calls
// whose path holds nothing but a validated id.

import * as pr from './pull-requests';
import { fieldsOf, isRecord, isList } from '../common/unknown-values';
import { num } from './gql-read';
import { present } from '../common/present';
import { maybe } from '../common/maybe';

export const MAX_TITLE = 256;
export const MAX_BODY = 65536; // GitHub's own limit for a body
const MAX_LIST = 100;

/** An error result: `error` in words the view shows, `code` for the caller. */
type Failure = pr.ErrorResult;

/** A check of one field's value. */
type Check = (v: unknown) => boolean;

/**
 * The fields of a change, once checkParams has accepted them: every field of
 * the kind but the optional ones is there and has passed its check.
 */
type Fields = {
  pullRequestId: string;
  title: string;
  body: string;
  base: string;
  head: string;
  draft?: boolean;
  repositoryId: string;
  type: string;
  id: string;
  reason: string;
  threadId: string;
  subjectId: string;
  content: string;
  event: string;
  pendingReviewId: string;
  headOid: string;
  method: string;
  path: string;
  users: string[];
  teams: string[];
  add: string[];
  remove: string[];
  runId: number;
  failedOnly?: boolean;
  jobId: number;
};

/** One kind of change (see KINDS). */
interface Kind<F = Fields> {
  fields: Record<string, Check>;
  optional?: string[];
  repository?: boolean;
  check?: (p: F) => string | null;
  mutation?: string | ((p: F) => string);
  variables?: (p: F) => Record<string, unknown>;
  rest?: (p: F, repo: string) => string;
  /** The repository's own id is read first and given to `variables` as `repositoryId`. */
  needsRepositoryId?: boolean;
  /** What the view gets besides the sentence, from the mutation's answer. */
  extra?: (data: Record<string, unknown>) => Record<string, unknown>;
  done: (p: F, data?: Record<string, unknown>) => string;
}

/** What gh needs to name the repository of a pull request. */
type Target = pr.ParsedRemote;

export const REACTIONS = ['THUMBS_UP', 'THUMBS_DOWN', 'LAUGH', 'HOORAY', 'CONFUSED', 'HEART', 'ROCKET', 'EYES'];
export const HIDE_REASONS = ['SPAM', 'ABUSE', 'OFF_TOPIC', 'OUTDATED', 'DUPLICATE', 'RESOLVED'];
export const REVIEW_EVENTS = ['COMMENT', 'APPROVE', 'REQUEST_CHANGES'];
export const UPDATE_METHODS = ['MERGE', 'REBASE'];

// --- Checks of the fields ---

export const isNodeId: Check = (v) => typeof v === 'string' && /^[A-Za-z0-9_=+/-]{1,200}$/.test(v);
export const isTitle: Check = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= MAX_TITLE && !/[\r\n]/.test(v);
export const isBody = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_BODY;
export const isText: Check = (v) => isBody(v) && v.trim().length > 0;
const isHash: Check = (v) => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);
const isPath: Check = (v) => typeof v === 'string' && v.length > 0 && v.length <= 4096 && !v.includes('\0');
export const isBool: Check = (v) => typeof v === 'boolean';
const isJobId: Check = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
export const oneOf =
  (...values: string[]): Check =>
  (v) =>
    values.some((known) => known === v);
export const listOf =
  (check: Check): Check =>
  (v) =>
    isList(v) && v.length <= MAX_LIST && v.every(check);
// A GitHub login (a bot's ends in [bot]) and a team's slug.
const isLogin: Check = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9-]{0,38}(?:\[bot])?$/.test(v);
const isTeamSlug: Check = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(v);

/** A name git refuses for how it starts or ends. */
const hasBadEnd = (v: string): boolean => v === '@' || v.startsWith('-') || v.startsWith('/') || v.endsWith('/') || v.endsWith('.') || v.endsWith('.lock');

/** A name git refuses for what it holds. */
// eslint-disable-next-line no-control-regex -- the control characters a ref name may not hold are what is looked for
const holdsBadText = (v: string): boolean => v.includes('..') || v.includes('//') || v.includes('@{') || /[\x00-\x20\x7f~^:?*[\\]/.test(v);

/** A branch name git itself would take (git check-ref-format, for refs/heads/<name>). */
export function isBranchName(v: unknown): boolean {
  if (typeof v !== 'string' || !v || v.length > 255) return false;
  if (hasBadEnd(v) || holdsBadText(v)) return false;
  return v.split('/').every((part) => part && !part.startsWith('.') && !part.endsWith('.lock'));
}

// --- What may be changed ---

const ISSUE_COMMENT = 'issue';
const REVIEW_COMMENT = 'review-comment';
const REVIEW = 'review';

/** What the kinds the Issues view runs too read of a change's fields. */
type CommentFields = Pick<Fields, 'type' | 'id' | 'body'>;

const COMMENT_KINDS = {
  'comment-edit': {
    // A review's own text may be emptied; a comment's may not.
    fields: { type: oneOf(ISSUE_COMMENT, REVIEW_COMMENT, REVIEW), id: isNodeId, body: isBody },
    check: (p) => (p.type === REVIEW || p.body.trim() ? null : 'A comment cannot be empty.'),
    mutation: (p) => {
      if (p.type === ISSUE_COMMENT) return 'mutation($id: ID!, $body: String!) { updateIssueComment(input: { id: $id, body: $body }) { clientMutationId } }';
      if (p.type === REVIEW_COMMENT) return 'mutation($id: ID!, $body: String!) { updatePullRequestReviewComment(input: { pullRequestReviewCommentId: $id, body: $body }) { clientMutationId } }';
      return 'mutation($id: ID!, $body: String!) { updatePullRequestReview(input: { pullRequestReviewId: $id, body: $body }) { clientMutationId } }';
    },
    variables: (p) => ({ id: p.id, body: p.body }),
    done: () => 'Comment saved.',
  },
  'comment-delete': {
    fields: { type: oneOf(ISSUE_COMMENT, REVIEW_COMMENT), id: isNodeId },
    mutation: (p) => (p.type === ISSUE_COMMENT ? 'mutation($id: ID!) { deleteIssueComment(input: { id: $id }) { clientMutationId } }' : 'mutation($id: ID!) { deletePullRequestReviewComment(input: { id: $id }) { clientMutationId } }'),
    variables: (p) => ({ id: p.id }),
    done: () => 'Comment deleted.',
  },
  'comment-hide': {
    fields: { id: isNodeId, reason: oneOf(...HIDE_REASONS) },
    mutation: 'mutation($id: ID!, $reason: ReportedContentClassifiers!) { minimizeComment(input: { subjectId: $id, classifier: $reason }) { clientMutationId } }',
    done: () => 'Comment hidden.',
  },
  'comment-unhide': {
    fields: { id: isNodeId },
    mutation: 'mutation($id: ID!) { unminimizeComment(input: { subjectId: $id }) { clientMutationId } }',
    done: () => 'Comment shown again.',
  },
} satisfies Record<string, Kind<CommentFields>>;

const REACTION_KINDS = {
  react: {
    fields: { subjectId: isNodeId, content: oneOf(...REACTIONS) },
    mutation: 'mutation($subjectId: ID!, $content: ReactionContent!) { addReaction(input: { subjectId: $subjectId, content: $content }) { clientMutationId } }',
    done: () => '',
  },
  unreact: {
    fields: { subjectId: isNodeId, content: oneOf(...REACTIONS) },
    mutation: 'mutation($subjectId: ID!, $content: ReactionContent!) { removeReaction(input: { subjectId: $subjectId, content: $content }) { clientMutationId } }',
    done: () => '',
  },
} satisfies Record<string, Kind<CommentFields>>;

/** The comments' and reactions' kinds, which issue-edits.ts takes as they are. */
export const SHARED_KINDS = { ...COMMENT_KINDS, ...REACTION_KINDS };

/**
 * Each kind: `fields` (name → check), `optional` field names, `repository`
 * when it runs one at a time with merges for the repository, and either
 * `mutation` + `variables` (GraphQL) or `rest` (a POST path from the fields).
 * `done` is the sentence shown afterwards ('' shows nothing).
 */
export const KINDS: Record<string, Kind> = {
  title: {
    fields: { pullRequestId: isNodeId, title: isTitle },
    mutation: 'mutation($pullRequestId: ID!, $title: String!) { updatePullRequest(input: { pullRequestId: $pullRequestId, title: $title }) { pullRequest { id } } }',
    variables: (p) => ({ pullRequestId: p.pullRequestId, title: p.title.trim() }),
    done: () => 'Title saved.',
  },
  body: {
    fields: { pullRequestId: isNodeId, body: isBody },
    mutation: 'mutation($pullRequestId: ID!, $body: String!) { updatePullRequest(input: { pullRequestId: $pullRequestId, body: $body }) { pullRequest { id } } }',
    done: () => 'Description saved.',
  },
  create: {
    fields: { base: isBranchName, head: isBranchName, title: isTitle, body: isBody, draft: isBool },
    optional: ['body', 'draft'],
    check: (p) => (p.base === p.head ? 'Choose two different branches.' : null),
    needsRepositoryId: true,
    mutation: `mutation($repositoryId: ID!, $base: String!, $head: String!, $title: String!, $body: String, $draft: Boolean) {
  createPullRequest(input: { repositoryId: $repositoryId, baseRefName: $base, headRefName: $head, title: $title, body: $body, draft: $draft }) { pullRequest { id number url } }
}`,
    variables: (p) => ({ repositoryId: p.repositoryId, base: p.base, head: p.head, title: p.title.trim(), body: p.body || null, draft: !!p.draft }),
    extra: (data) => {
      const made = fieldsOf(fieldsOf(data.createPullRequest).pullRequest);
      return { number: made.number ?? null, url: made.url ?? null };
    },
    done: (p, data) => {
      const number = num(fieldsOf(fieldsOf(fieldsOf(data).createPullRequest).pullRequest).number);
      if (!number) return 'Pull request created.';
      return p.draft ? `Pull request #${number} created as a draft.` : `Pull request #${number} created.`;
    },
  },
  base: {
    fields: { pullRequestId: isNodeId, base: isBranchName },
    repository: true,
    mutation: 'mutation($pullRequestId: ID!, $base: String!) { updatePullRequest(input: { pullRequestId: $pullRequestId, baseRefName: $base }) { pullRequest { id } } }',
    done: (p) => `The base is ${p.base} now.`,
  },
  comment: {
    fields: { pullRequestId: isNodeId, body: isText },
    mutation: 'mutation($pullRequestId: ID!, $body: String!) { addComment(input: { subjectId: $pullRequestId, body: $body }) { clientMutationId } }',
    done: () => 'Comment added.',
  },
  ...COMMENT_KINDS,
  'thread-reply': {
    fields: { threadId: isNodeId, body: isText },
    mutation: 'mutation($threadId: ID!, $body: String!) { addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $threadId, body: $body }) { clientMutationId } }',
    done: () => 'Reply added.',
  },
  'thread-resolve': {
    fields: { threadId: isNodeId },
    mutation: 'mutation($threadId: ID!) { resolveReviewThread(input: { threadId: $threadId }) { clientMutationId } }',
    done: () => 'Conversation resolved.',
  },
  'thread-unresolve': {
    fields: { threadId: isNodeId },
    mutation: 'mutation($threadId: ID!) { unresolveReviewThread(input: { threadId: $threadId }) { clientMutationId } }',
    done: () => 'Conversation unresolved.',
  },
  ...REACTION_KINDS,
  review: {
    // A review the account started on GitHub and left pending is the one submitted.
    fields: { pullRequestId: isNodeId, event: oneOf(...REVIEW_EVENTS), body: isBody, pendingReviewId: isNodeId },
    optional: ['body', 'pendingReviewId'],
    check: (p) => (p.event !== 'APPROVE' && !(p.body || '').trim() ? 'Write what the review says.' : null),
    mutation: (p) =>
      p.pendingReviewId
        ? 'mutation($pendingReviewId: ID!, $event: PullRequestReviewEvent!, $body: String) { submitPullRequestReview(input: { pullRequestReviewId: $pendingReviewId, event: $event, body: $body }) { clientMutationId } }'
        : 'mutation($pullRequestId: ID!, $event: PullRequestReviewEvent!, $body: String) { addPullRequestReview(input: { pullRequestId: $pullRequestId, event: $event, body: $body }) { clientMutationId } }',
    variables: (p) => (p.pendingReviewId ? { pendingReviewId: p.pendingReviewId, event: p.event, body: p.body || null } : { pullRequestId: p.pullRequestId, event: p.event, body: p.body || null }),
    done: (p) => present(({ APPROVE: 'Review submitted: approved.', REQUEST_CHANGES: 'Review submitted: changes requested.', COMMENT: 'Review submitted.' } as Record<string, string>)[p.event], 'review event'),
  },
  'update-branch': {
    fields: { pullRequestId: isNodeId, headOid: isHash, method: oneOf(...UPDATE_METHODS) },
    repository: true,
    mutation: 'mutation($pullRequestId: ID!, $headOid: GitObjectID!, $method: PullRequestBranchUpdateMethod!) { updatePullRequestBranch(input: { pullRequestId: $pullRequestId, expectedHeadOid: $headOid, updateMethod: $method }) { clientMutationId } }',
    done: (p) => (p.method === 'REBASE' ? 'The branch is rebased on its base.' : 'The base is merged into the branch.'),
  },
  viewed: {
    fields: { pullRequestId: isNodeId, path: isPath },
    mutation: 'mutation($pullRequestId: ID!, $path: String!) { markFileAsViewed(input: { pullRequestId: $pullRequestId, path: $path }) { clientMutationId } }',
    done: () => '',
  },
  unviewed: {
    fields: { pullRequestId: isNodeId, path: isPath },
    mutation: 'mutation($pullRequestId: ID!, $path: String!) { unmarkFileAsViewed(input: { pullRequestId: $pullRequestId, path: $path }) { clientMutationId } }',
    done: () => '',
  },
  reviewers: {
    // The whole set, as the sidebar holds it: whoever is left out is no longer asked.
    fields: { pullRequestId: isNodeId, users: listOf(isLogin), teams: listOf(isTeamSlug) },
    mutation: 'mutation($pullRequestId: ID!, $users: [String!], $teams: [String!]) { requestReviewsByLogin(input: { pullRequestId: $pullRequestId, userLogins: $users, teamSlugs: $teams, union: false }) { clientMutationId } }',
    done: () => 'Reviewers saved.',
  },
  labels: {
    fields: { pullRequestId: isNodeId, add: listOf(isNodeId), remove: listOf(isNodeId) },
    check: (p) => (p.add.length || p.remove.length ? null : 'Nothing to change.'),
    mutation: `mutation($pullRequestId: ID!, $add: [ID!]!, $remove: [ID!]!, $adding: Boolean!, $removing: Boolean!) {
  added: addLabelsToLabelable(input: { labelableId: $pullRequestId, labelIds: $add }) @include(if: $adding) { clientMutationId }
  removed: removeLabelsFromLabelable(input: { labelableId: $pullRequestId, labelIds: $remove }) @include(if: $removing) { clientMutationId }
}`,
    variables: (p) => ({ pullRequestId: p.pullRequestId, add: p.add, remove: p.remove, adding: p.add.length > 0, removing: p.remove.length > 0 }),
    done: () => 'Labels saved.',
  },
  assignees: {
    fields: { pullRequestId: isNodeId, add: listOf(isNodeId), remove: listOf(isNodeId) },
    check: (p) => (p.add.length || p.remove.length ? null : 'Nothing to change.'),
    mutation: `mutation($pullRequestId: ID!, $add: [ID!]!, $remove: [ID!]!, $adding: Boolean!, $removing: Boolean!) {
  added: addAssigneesToAssignable(input: { assignableId: $pullRequestId, assigneeIds: $add }) @include(if: $adding) { clientMutationId }
  removed: removeAssigneesFromAssignable(input: { assignableId: $pullRequestId, assigneeIds: $remove }) @include(if: $removing) { clientMutationId }
}`,
    variables: (p) => ({ pullRequestId: p.pullRequestId, add: p.add, remove: p.remove, adding: p.add.length > 0, removing: p.remove.length > 0 }),
    done: () => 'Assignees saved.',
  },
  rerun: {
    // A workflow run: its failed jobs (and what depends on them), or all of it.
    fields: { runId: isJobId, failedOnly: isBool },
    optional: ['failedOnly'],
    rest: (p, repo) => `repos/${repo}/actions/runs/${p.runId}/${p.failedOnly === false ? 'rerun' : 'rerun-failed-jobs'}`,
    done: (p) => (p.failedOnly === false ? 'The workflow runs again.' : 'The failed jobs run again.'),
  },
  'rerun-job': {
    fields: { jobId: isJobId },
    rest: (p, repo) => `repos/${repo}/actions/jobs/${p.jobId}/rerun`,
    done: () => 'The job runs again.',
  },
};

/**
 * The fields of a change once checked, or { error }. Only the kind's own
 * fields (and `remote`, `kind`) may be there; all but the optional ones must.
 */
/** What checking the parameters of a change reads of its kind (pull-request-edits.ts and actions-edits.ts share the check). */
interface CheckableKind<Fields> {
  fields: Record<string, (v: unknown) => boolean>;
  optional?: string[];
  check?: (p: Fields) => string | null;
}

/** The values the kind accepts, by field, or the first refusal: only the kind's own fields (and `remote`, `kind`). */
function readFields(checks: Record<string, (v: unknown) => boolean>, input: Record<string, unknown>, kind: string): { error: string } | { fields: Record<string, unknown> } {
  const fields: Record<string, unknown> = {};
  for (const key of Object.keys(input)) {
    if (key === 'kind' || key === 'remote') continue;
    if (!Object.hasOwn(checks, key)) return { error: `A ${kind} change takes no ${key}` };
    const value = input[key];
    if (value === undefined || value === null) continue;
    if (!present(checks[key], 'check')(value)) return { error: `Not a valid ${key}` };
    fields[key] = value;
  }
  return { fields };
}

/** The first field the kind needs that `values` does not have. */
const missingOf = (kind: CheckableKind<never>, values: Record<string, unknown>): string | undefined => Object.keys(kind.fields).find((key) => values[key] === undefined && !(kind.optional || []).includes(key));

/** Whether `values`, which readFields gave (each one passed its check), has every field the kind needs: what Fields says it has. */
const hasEveryField = <Fields>(kind: CheckableKind<Fields>, values: Record<string, unknown>): values is Record<string, unknown> & Fields => missingOf(kind, values) === undefined;

/**
 * The fields of a change once checked, or { error }: only the kind's own fields
 * (and `remote`, `kind`). `kinds` is the table of kinds; `unknownKind` starts
 * the refusal of a kind that is not in it.
 */
export function checkChangeParams<Kind extends CheckableKind<Fields>, Fields>(kinds: Record<string, Kind>, params: unknown, unknownKind: string): { error: string } | { spec: Kind; fields: Fields } {
  if (!isRecord(params)) return { error: 'Nothing to change' };
  const kind = String(params.kind);
  const spec = Object.hasOwn(kinds, kind) ? kinds[kind] : null;
  if (!spec) return { error: `${unknownKind}: ${kind}` };
  const read = readFields(spec.fields, params, kind);
  if ('error' in read) return read;
  if (!hasEveryField<Fields>(spec, read.fields)) return { error: `A ${kind} change needs ${String(missingOf(spec, read.fields))}` };
  const refused = spec.check?.(read.fields);
  if (refused) return { error: refused };
  return { spec, fields: read.fields };
}

export function checkParams(params: unknown): { error: string } | { spec: Kind; fields: Fields } {
  return checkChangeParams<Kind, Fields>(KINDS, params, 'Unknown pull request change');
}

/** GitHub's refusals worth putting in plainer words; the rest are shown as GitHub words them. */
export function editFailure(failure: Failure): Failure {
  // What a REST call or a query gave back, which may be nothing.
  const text = maybe(failure)?.error || '';
  if (/approve your own pull request/i.test(text)) return { ...failure, error: 'You cannot approve your own pull request.' };
  if (/request changes on your own pull request/i.test(text)) return { ...failure, error: 'You cannot request changes on your own pull request.' };
  if (/one pending review/i.test(text)) return { ...failure, error: 'You have a pending review on GitHub: submit or delete it there first.' };
  if (/Could not resolve to a node/i.test(text)) return { error: 'GitHub no longer has it: it may have been deleted meanwhile. Refresh to see the pull request as it is now.', code: 'not-found' };
  if (/expected head oid|head branch was modified|head sha/i.test(text)) return { ...failure, error: 'New commits reached the branch since it was read. Look at them, then try again.' };
  return failure;
}

async function runRest(target: Target, path: string): Promise<Failure | { ok: true }> {
  let result: pr.GhResult;
  try {
    result = await pr.run(['api', '--hostname', target.host, '--method', 'POST', path], { timeoutMs: pr.ACTION_TIMEOUT_MS });
  } catch (err) {
    return pr.thrownFailure(err);
  }
  if (result.code !== 0) return pr.ghFailure(result, target);
  return { ok: true };
}

const REPOSITORY_ID_QUERY = 'query($owner: String!, $repo: String!) { repository(owner: $owner, name: $repo) { id } }';

/** The repository's id (what createPullRequest names it by), or the failure. */
async function repositoryIdOf(target: Target): Promise<Failure | { id: string }> {
  const found = await pr.graphql<{ repository?: { id?: string } }>(target, REPOSITORY_ID_QUERY, { owner: target.owner, repo: target.repo });
  if (!found.ok) return found;
  const id = found.data.repository?.id;
  return id ? { id } : { error: 'GitHub did not say which repository this is.', code: 'gh-failed' };
}

/** What a change answered: the data of its mutation (none for a REST call), or the failure. */
type Ran = Failure | { ok: true; data?: Record<string, unknown> };

/** Runs one checked change: the REST call, or the mutation (with the repository's id read first when the kind names it). */
async function runChange(spec: Kind, fields: Fields, target: Target): Promise<Ran> {
  if (spec.rest) {
    const answer = await runRest(target, spec.rest(fields, `${target.owner}/${target.repo}`));
    return answer.ok ? { ok: true } : editFailure(answer);
  }
  const given = { ...fields };
  if (spec.needsRepositoryId) {
    const repository = await repositoryIdOf(target);
    if ('error' in repository) return editFailure(repository);
    given.repositoryId = repository.id;
  }
  const mutation = typeof spec.mutation === 'function' ? spec.mutation(given) : String(spec.mutation);
  const variables = spec.variables ? spec.variables(given) : given;
  const answer = await pr.graphql(target, mutation, variables, pr.ACTION_TIMEOUT_MS, { repository: false });
  return answer.ok ? { ok: true, data: answer.data } : editFailure(answer);
}

/** What the view gets of a change's answer besides the sentence. */
const extraOf = (spec: Kind, data: Record<string, unknown> | undefined): Record<string, unknown> => (spec.extra && data ? spec.extra(data) : {});

/** One change to a pull request on GitHub: { ok, message } or { error, code }; a created one adds its number and url. */
export async function edit(dir: string, params: Record<string, unknown> = {}): Promise<Failure | ({ ok: true; kind: unknown; message: string } & Record<string, unknown>)> {
  const checked = checkParams(params);
  if ('error' in checked) return { error: checked.error, code: 'bad-request' };
  const { spec, fields } = checked;
  const { target, failure } = await pr.targetFor(dir, typeof params.remote === 'string' ? params.remote : null);
  if (failure) return failure;
  if (spec.repository && !pr.claim(dir)) return { error: 'Another pull request action is still running for this repository.', code: 'busy' };
  try {
    const ran = await runChange(spec, fields, target);
    if (!ran.ok) return ran;
    pr.info('[pull-requests]', params.kind, `${target.owner}/${target.repo}`);
    return { ok: true, kind: params.kind, message: spec.done(fields, ran.data), ...extraOf(spec, ran.data) };
  } finally {
    if (spec.repository) pr.release(dir);
  }
}
