// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue in words, on the desktop and on a phone: each state says what happens and what the user can do.
import type { MergeQueueStateDto, QueueCheck, QueueFix, QueueItem, QueueRejection } from './remote/dto-merge-queue';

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

/** What the user can do with a rejected commit. */
function adviceText(reason: QueueRejection): string {
  const fix = reason === 'conflict' ? 'solve the conflict in its worktree' : 'fix it and send a new commit';
  return `The session that sent it was told, and can ${fix}. Retry runs this commit again as it is. Withdraw takes it out of the queue; the commit stays in its worktree.`;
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

const mainFolderText = (why: string): string => `${why} It is brought up by itself once that is solved.`;

export { WAITING_TITLE, WITHDRAW_QUESTION, adviceText, checkText, fixText, headline, mainFolderText, rejectionText, waitText, waitingCount };
