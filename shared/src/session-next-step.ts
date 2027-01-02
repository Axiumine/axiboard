// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session waits for: the user, itself, the review of what it made, or
// nothing. It comes from what the session is doing now and from the pull
// requests it is linked to; the lists group by it ("Next step"). The words for
// those pull requests are here too.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
type PullRequestState = 'OPEN' | 'CLOSED' | 'MERGED';

/** A pull request a session is linked to, as GitHub last said it is. */
type SessionPullRequest = {
  url: string;
  /** OWNER/REPO. */
  repo: string;
  number: number;
  title: string;
  /** Not there while GitHub has not said. */
  state?: PullRequestState;
  isDraft: boolean;
  /** APPROVED, CHANGES_REQUESTED or REVIEW_REQUIRED. */
  review: string | null;
  /** SUCCESS, FAILURE, ERROR, PENDING or EXPECTED. */
  checks: string | null;
  /** When GitHub said so. */
  readAt?: number;
};

type NextStepKey = 'attention' | 'working' | 'awaiting' | 'review' | 'done' | 'idle';
/** What a session is doing now: `ready` and `stopped` say nothing of what comes next. */
type DoingNow = 'attention' | 'working' | 'awaiting' | 'ready' | 'idle' | 'stopped';
type PullRequestTone = 'open' | 'draft' | 'trouble' | 'merged' | 'closed' | 'unknown';

/** The groups, in their order. */
const NEXT_STEPS: [NextStepKey, string][] = [
  ['attention', 'Needs you'],
  ['working', 'Working'],
  ['awaiting', 'Awaiting'],
  ['review', 'In review'],
  ['done', 'Done'],
  ['idle', 'Idle'],
];

const FAILED = ['FAILURE', 'ERROR'];
const RUNNING = ['PENDING', 'EXPECTED'];
/** What GitHub said longer ago than this is shown with its time. */
const FRESH_MS = 5 * 60_000;

const isOpen = ({ state }: SessionPullRequest): boolean => state === 'OPEN';
const hasFailed = ({ checks }: SessionPullRequest): boolean => checks !== null && FAILED.includes(checks);
const isTrouble = (pr: SessionPullRequest): boolean => isOpen(pr) && (hasFailed(pr) || pr.review === 'CHANGES_REQUESTED');

/** The first that holds: it asks, it works, it waits for something else than the user, one of its pull requests is open, all of them are over, or none of these. */
function nextStepOf(now: DoingNow, pullRequests: readonly SessionPullRequest[]): NextStepKey {
  if (now === 'attention' || now === 'working' || now === 'awaiting') return now;
  const known = pullRequests.filter(({ state }) => state);
  if (known.some(isOpen)) return 'review';
  return known.length > 0 ? 'done' : 'idle';
}

/** The one a row has room for: an open one with something to mend, an open one, else the last. */
function mainPullRequest(pullRequests: readonly SessionPullRequest[]): SessionPullRequest | undefined {
  return pullRequests.find(isTrouble) ?? pullRequests.find(isOpen) ?? pullRequests.at(-1);
}

function toneOf(pr: SessionPullRequest): PullRequestTone {
  if (isTrouble(pr)) return 'trouble';
  if (pr.state === 'OPEN') return pr.isDraft ? 'draft' : 'open';
  if (pr.state === 'MERGED') return 'merged';
  return pr.state === 'CLOSED' ? 'closed' : 'unknown';
}

/** What an open one waits for, each in a few words. */
function openSigns({ isDraft, checks, review }: SessionPullRequest): string[] {
  return [isDraft ? 'draft' : 'open', checks !== null && FAILED.includes(checks) ? 'checks failed' : '', checks !== null && RUNNING.includes(checks) ? 'checks running' : '', review === 'CHANGES_REQUESTED' ? 'changes requested' : '', review === 'APPROVED' ? 'approved' : ''].filter(Boolean);
}

const timeOf = (at: number): string => {
  const date = new Date(at);
  const two = (part: number): string => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
};

/** “owner/shop#204 Fix the cart · open · checks failed”, with the time when GitHub said so long ago. */
function pullRequestText(pr: SessionPullRequest, now: number): string {
  const { repo, number, title, state, readAt } = pr;
  const name = [`${repo}#${number}`, title].filter(Boolean).join(' ');
  if (!state || readAt === undefined) return `${name} · not read from GitHub yet`;
  const signs = state === 'OPEN' ? openSigns(pr) : [state === 'MERGED' ? 'merged' : 'closed'];
  // One that is over does not change any more.
  const isOld = state === 'OPEN' && now - readAt > FRESH_MS;
  return [name, ...signs, ...(isOld ? [`as of ${timeOf(readAt)}`] : [])].join(' · ');
}

/** “#204 ✕ +1”, for a row: a cross on one with something to mend, and how many more there are. */
function pullRequestShort(pullRequests: readonly SessionPullRequest[]): string {
  const pr = mainPullRequest(pullRequests);
  if (!pr) return '';
  const more = pullRequests.length > 1 ? `+${pullRequests.length - 1}` : '';
  return [`#${pr.number}`, isTrouble(pr) ? '✕' : '', more].filter(Boolean).join(' ');
}

export type { SessionPullRequest, PullRequestState, PullRequestTone, NextStepKey };

export { NEXT_STEPS, nextStepOf, mainPullRequest, toneOf, pullRequestText, pullRequestShort };
