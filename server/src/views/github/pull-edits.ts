// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pull request's title, sidebar and review, and a new pull request: asked through dialogs.
import { REVIEW_EVENTS, reviewProblem, sideChange, titleProblem } from '@axiboard/shared/pulls-detail-model';
import type { CandidatesAnswer, PullRequestHead, PullRequestLabel, PullRequestPerson, PullRequestReviewEvent } from '@axiboard/shared/remote/dto-review';
import { messageOf } from '../../ui/hooks';
import { pickMany } from '../forges/dialogs';
import { withRemote } from '../forges/repo';
import { answered } from '../forges/text';
import type { MessageContext } from './message-actions';
import type { PullContext } from './pull-actions';
import { editPull } from './pulls-data';

export async function editTitle({ dialogs, change, link, ref, head }: MessageContext): Promise<void> {
  if (!change.ready()) return;
  const title = await dialogs.prompt({ title: 'Edit title', label: 'Title', verb: 'save', initial: head.title });
  if (title === null || title.trim() === head.title) return;
  const problem = titleProblem(title);
  if (problem) {
    dialogs.notice(problem, 'error');
    return;
  }
  await change.send(() => editPull(link, ref, { kind: 'title', pullRequestId: head.id, title: title.trim() }), 'Title updated.', 'GitHub did not take the title.');
}

export type Side = 'reviewers' | 'assignees' | 'labels';

const SIDE_TITLES: Record<Side, string> = { reviewers: 'Reviewers', assignees: 'Assignees', labels: 'Labels' };
/** A reviewer is named by login, a label and an assignee by id. */
const keyOf = (side: Side, item: PullRequestLabel | PullRequestPerson): string => ('login' in item && side === 'reviewers' ? item.login : item.id);
const nameOf = (item: PullRequestLabel | PullRequestPerson): string => ('login' in item ? item.login : item.name);

/** What the pull request has on a side now, each with the name it is known by. */
function heldNow(side: Side, head: PullRequestHead): { id: string; title: string }[] {
  if (side === 'reviewers') return head.reviewers.filter((one) => one.kind !== 'team').map((one) => ({ id: one.login, title: one.login }));
  if (side === 'labels') return head.labels.map((one) => ({ id: one.id, title: one.name }));
  return head.assignees.map((one) => ({ id: one.id, title: one.login }));
}

type Candidate = PullRequestLabel | PullRequestPerson;

async function ask({ dialogs, link, ref }: MessageContext, side: Side, query: string): Promise<CandidatesAnswer | null> {
  const kind = side === 'labels' ? ('labels' as const) : ('users' as const);
  try {
    return answered(await link.request('get-pull-request-candidates', ref.projectId, ref.folder, withRemote(ref, { kind, ...(query ? { query } : {}) })), 'The list could not be read.');
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
    return null;
  }
}

/** The author cannot review their own pull request. */
const allowed = (side: Side, head: PullRequestHead, items: readonly Candidate[]): Candidate[] => items.filter((item) => !(side === 'reviewers' && 'login' in item && item.login === head.author));

const partial = (answer: CandidatesAnswer): boolean => (answer.totalCount ?? 0) > (answer.items?.length ?? 0);

/** What may be chosen; asked again with a name when GitHub gave only part of them. null when left or unreadable. */
async function candidates(context: MessageContext, side: Side, query = ''): Promise<Candidate[] | null> {
  const answer = await ask(context, side, query);
  if (!answer) return null;
  const items = allowed(side, context.head, answer.items ?? []);
  if (query || !partial(answer)) return items;
  const name = await context.dialogs.prompt({ title: SIDE_TITLES[side], label: 'Type a name', verb: 'find' });
  if (name === null) return null;
  return name.trim() ? await candidates(context, side, name.trim()) : items;
}

export async function editSide(context: MessageContext, side: Side): Promise<void> {
  const { dialogs, change, link, ref, head } = context;
  if (!change.ready()) return;
  const items = await candidates(context, side);
  if (!items) return;
  const held = heldNow(side, head);
  const offered = items.map((item) => ({ id: keyOf(side, item), title: nameOf(item) }));
  // What is chosen already shows too, though the forge offers it no more (a bot, someone past the first page).
  const choices = [...held.filter((one) => !offered.some((other) => other.id === one.id)), ...offered];
  if (!choices.length) {
    dialogs.notice(side === 'reviewers' ? "No one else to ask: GitHub takes no review from the pull request's author." : 'Nothing found.', 'error');
    return;
  }
  const chosen = await pickMany(
    dialogs,
    SIDE_TITLES[side],
    choices,
    held.map((one) => one.id),
  );
  const params = chosen && sideChange(side, head, chosen);
  if (params) await change.send(() => editPull(link, ref, params), `${SIDE_TITLES[side]} updated.`, 'GitHub did not take the change.');
}

/** The review's choices: on one's own pull request GitHub takes only a comment. */
export const reviewEvents = (mine: boolean): { id: PullRequestReviewEvent; title: string; detail: string; disabled: boolean }[] => REVIEW_EVENTS.map(({ key, label, help }) => ({ id: key, title: label, detail: help, disabled: mine && key !== 'COMMENT' }));

export async function submitReview({ dialogs, change, link, ref, head }: MessageContext, event: PullRequestReviewEvent, body: string): Promise<boolean> {
  const problem = reviewProblem(event, body, head.mine);
  if (problem) {
    dialogs.notice(problem, 'error');
    return false;
  }
  const label = REVIEW_EVENTS.find((one) => one.key === event)?.label ?? event;
  const text = body.trim() || 'Without a comment.';
  if (!(await dialogs.confirm({ title: `${label}: #${head.number}?`, text, yes: 'Submit review' }))) return false;
  const pending = head.pendingReviewId ? { pendingReviewId: head.pendingReviewId } : {};
  return change.send(() => editPull(link, ref, { kind: 'review', pullRequestId: head.id, event, ...(body.trim() ? { body } : {}), ...pending }), 'Review submitted.', 'GitHub did not take the review.');
}

export async function updateBranch({ dialogs, change, link, ref, head }: MessageContext): Promise<void> {
  const methods = [
    { id: 'MERGE', title: 'Update with merge commit' },
    { id: 'REBASE', title: 'Update with rebase' },
  ];
  const method = await dialogs.pick({ title: 'Update branch', choices: methods });
  if (method !== 'MERGE' && method !== 'REBASE') return;
  const title = method === 'MERGE' ? 'Update with merge commit' : 'Update with rebase';
  if (!(await dialogs.confirm({ title, text: `The latest changes from ${head.base} go into ${head.head}, on GitHub.`, yes: 'Update branch' }))) return;
  await change.send(() => editPull(link, ref, { kind: 'update-branch', pullRequestId: head.id, headOid: head.headOid, method }), 'Branch updated.', 'GitHub did not update it.');
}

async function readBranches({ link, ref }: PullContext, query: string) {
  return answered(await link.request('get-pull-request-branches', ref.projectId, ref.folder, withRemote(ref, query ? { query } : {})), 'The branches could not be read.');
}

/** The branch picked, with the repository's default as the same answer names it; null when left. */
async function branch(context: PullContext, title: string, initial?: string): Promise<{ name: string; usual: string | undefined } | null> {
  const { dialogs } = context;
  // The one it starts on is said before anything is typed, as the desktop's field is filled with it.
  const label = initial ? `Find a branch. Empty lists them, ${initial} selected.` : 'Find a branch';
  const query = await dialogs.prompt({ title, label, verb: 'find' });
  if (query === null) return null;
  const answer = await readBranches(context, query.trim());
  const usual = answer.defaultBranch ?? undefined;
  const first = initial ?? usual;
  const name = await dialogs.pick({ title, choices: (answer.branches ?? []).map((one) => ({ id: one, title: one })), ...(first ? { initial: first } : {}) });
  return name === null ? null : { name, usual };
}

/** The branches a new pull request starts from, as a branch's menu names them. */
interface PullFrom {
  readonly head: string;
  /** Into this one unless another is picked; the repository's default without it. */
  readonly base?: string | undefined;
}

/** Where a new pull request goes unless another branch is picked: the one asked for, else the repository's default. */
async function intoOf(context: PullContext, from: PullFrom | undefined, usual: string | undefined): Promise<string | undefined> {
  if (!from) return usual;
  return from.base ?? (await readBranches(context, '')).defaultBranch ?? undefined;
}

/** The title of a new pull request, or null when left or not one GitHub takes. */
async function titleOf({ dialogs }: PullContext, head: string, base: string): Promise<string | null> {
  const title = await dialogs.prompt({ title: 'New pull request', label: `Title (${head} → ${base})`, verb: 'set' });
  if (title === null) return null;
  const problem = titleProblem(title);
  if (!problem) return title;
  dialogs.notice(problem, 'error');
  return null;
}

/** The branches, title, description and draft mark of a new pull request, or null when left. */
async function draftOf(context: PullContext, from: PullFrom | undefined): Promise<{ head: string; base: string; title: string; body: string; draft: boolean } | null> {
  const { dialogs } = context;
  const source = from ? { name: from.head, usual: undefined } : await branch(context, 'Branch to merge');
  if (source === null) return null;
  const target = await branch(context, 'Branch to merge into', await intoOf(context, from, source.usual));
  if (target === null) return null;
  const head = source.name;
  const base = target.name;
  if (head === base) {
    dialogs.notice('Choose two different branches.', 'error');
    return null;
  }
  const title = await titleOf(context, head, base);
  if (title === null) return null;
  const body = await dialogs.prompt({ title: 'Describe the pull request', verb: 'set', multiline: true });
  if (body === null) return null;
  const kind = await dialogs.pick({
    title: 'Create pull request',
    choices: [
      { id: 'ready', title: 'Create pull request' },
      { id: 'draft', title: 'Create as a draft' },
    ],
  });
  return kind === null ? null : { head, base, title: title.trim(), body, draft: kind === 'draft' };
}

export async function newPull(context: PullContext, from?: PullFrom): Promise<void> {
  const { change, link, ref, dialogs } = context;
  if (!change.ready()) return;
  try {
    const draft = await draftOf(context, from);
    if (draft) await change.send(() => editPull(link, ref, { kind: 'create', ...draft }), 'Pull request created.', 'GitHub did not create the pull request.');
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
  }
}
