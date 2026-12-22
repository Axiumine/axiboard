// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue in words, on the desktop and on a phone: each state says what happens and what the user can do.
import type { MergeQueueStateDto, QueueCheck, QueueFix, QueueItem, QueueLanding, QueueRejection } from './remote/dto-merge-queue';

const WAITING_TITLE = 'Commits and decisions of the merge queue that wait for you';
const WITHDRAW_QUESTION = 'Take this commit out of the queue? It stays in the worktree of its session.';

const REJECTIONS: Record<QueueRejection, string> = {
  'check-failed': 'The check failed with this commit.',
  conflict: 'This commit conflicts with the target branch.',
  dependency: 'A commit it waits for did not land.',
  timeout: 'The check took too long with this commit.',
  abandoned: 'Nobody dealt with this commit in time.',
  unknown: 'The queue did not accept this commit, and gave no reason.',
};

const rejectionText = (reason: QueueRejection): string => REJECTIONS[reason];

/** Who is left with the commit: its session, a fixer, or nobody that is known. */
function whoText({ sessionId, fix, failure }: QueueItem): string {
  if (fix) return fix.sessionId ? 'Its fixer can send a new commit in its place.' : 'Start a fixer to have it taken up.';
  if (!sessionId) return 'No session is known to have sent it.';
  const does = failure?.reason === 'conflict' ? 'solve the conflict in its worktree' : 'fix it and send a new commit';
  return `The session that sent it was told, and can ${does}.`;
}

/** What the user can do with a rejected commit. */
function adviceText(item: QueueItem): string {
  const retry = item.failure?.retry
    ? 'Retry runs this commit again as it is.'
    : 'It cannot be retried any more: its time has passed. A session can send the same commit again with land.';
  return `${whoText(item)} ${retry} Withdraw takes it out of the queue; the commit stays in its worktree.`;
}

/** How many things wait for the user: rejected commits, a push to approve, a queue that gave up. */
function waitingCount({ enabled, items, drain }: MergeQueueStateDto): number {
  if (!enabled) return 0;
  const asks = drain === 'awaiting-approval' || drain === 'stopped' ? 1 : 0;
  return items.filter(item => item.state === 'rejected').length + asks;
}

const commits = (count: number): string => (count === 1 ? '1 commit' : `${count} commits`);

const SENTENCES: [(state: MergeQueueStateDto) => boolean, (state: MergeQueueStateDto, pending: number) => string][] = [
  [state => state.target === null && state.problem === null, () => 'Reading the queue...'],
  [state => state.target === null, () => 'The queue cannot be read, so what waits in it is not known.'],
  [state => state.paused, () => 'Paused: nothing is checked and nothing lands. Sessions can still send commits. Resume to go on.'],
  [state => state.drain === 'awaiting-approval', state => `The check passed. Nothing lands on ${state.target} until you approve it.`],
  [state => state.drain === 'stopped', () => 'The queue gave up after several failures. Read why below, then try again.'],
  [state => state.drain === 'retrying', () => 'The last attempt failed. The queue tries again by itself.'],
  [state => state.check !== null, state => `Checking ${commits((state.check as QueueCheck).entries.length)}. Those that pass land on ${state.target}.`],
  [state => state.drain === 'running', () => 'Starting the check.'],
  [(state) => state.items.some(item => item.state === 'queued'), (state, pending) => `${commits(pending)} waiting to be checked.`],
];

/** What the queue does now, in one line. */
function headline(state: MergeQueueStateDto): string {
  const found = SENTENCES.find(([is]) => is(state));
  const pending = state.items.filter(item => item.state === 'queued').length;
  return found ? found[1](state, pending) : 'Nothing is waiting. Sessions send their commits here when they are ready to land.';
}

/** The step of the check and, when a batch failed, how the failing commit is looked for. */
function checkText({ step, search, entries }: QueueCheck, items: readonly QueueItem[]): string[] {
  const titleOf = (id: string): string => items.find(item => item.id === id)?.title ?? id;
  const named = (ids: string[]): string => ids.map(titleOf).join(', ');
  const running = step ? `Running "${step}" on ${commits(entries.length)}.` : `Preparing ${commits(entries.length)}.`;
  if (!search) return [running];
  const parts: [string, string[]][] = [
    ['Checking now', search.testing], ['Passed', search.passed], ['Fails the check', search.failed], ['Not checked yet', search.waiting],
  ];
  return [
    running,
    'The check failed on these commits together, so the queue splits them in parts to find the one that breaks it.',
    ...parts.filter(([, ids]) => ids.length).map(([label, ids]) => `${label}: ${named(ids)}.`),
  ];
}

/** Why a queued commit is not being checked, when it waits behind another. */
function waitText({ blockedBy }: QueueItem, items: readonly QueueItem[]): string | null {
  return blockedBy ? `Waits behind a rejected commit: ${items.find(item => item.id === blockedBy)?.title ?? blockedBy}.` : null;
}

/** Whether a fixer is on a rejected commit. */
const fixText = ({ sessionId }: QueueFix): string => (sessionId ? 'A fixer session is working on it.' : 'Nobody is dealing with it.');

/** The commits that have not landed yet: what an approval is for. */
const pendingOf = (items: readonly QueueItem[]): QueueItem[] => items.filter(item => item.state === 'queued' || item.state === 'verifying');

const approvalText = (pending: readonly QueueItem[]): string => `Waiting for your yes: ${pending.map(item => item.title).join(', ')}.`;

const LANDINGS: Record<QueueLanding, (target: string) => string> = {
  direct: target => `Commits that pass the check land on ${target} by themselves.`,
  approve: target => `Commits that pass the check wait for your yes before they land on ${target}.`,
  integration: target => `Commits that pass the check land on ${target}, which one pull request takes to the default branch.`,
};

/** How commits land, and which other projects the queue is for; null until the queue has been read. */
function landingText({ target, landing, sharedWith }: MergeQueueStateDto): string | null {
  if (target === null) return null;
  const shared = sharedWith.length ? ` The queue is shared with ${sharedWith.join(', ')}.` : '';
  return LANDINGS[landing](target) + shared;
}

/** Whether what waits in the queue is not known: there is nothing to pause then. */
const isUnreadable = ({ target, problem }: MergeQueueStateDto): boolean => target === null && problem !== null;

const mainFolderText = (why: string): string => `${why} It is brought up by itself once that is solved.`;

export {
  WAITING_TITLE, WITHDRAW_QUESTION, adviceText, approvalText, checkText, fixText, headline, isUnreadable, landingText, mainFolderText, pendingOf,
  rejectionText, waitText, waitingCount,
};
