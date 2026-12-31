// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words and small rules of the work that goes on with nobody there, the same on the computer and on a paired device:
// the window of a night, the rows of its queue, what an agent used, and a pull request to send back.

import type { MorningRow, NightItemView } from './remote/dto-agents-unattended';
import type { SessionPullRequest } from './session-next-step';

const at = (now: Date, days: number, time: string): number => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, Number(time.slice(0, 2)), Number(time.slice(3, 5))).getTime();

/** The window of a night from two times as "HH:MM": the one that is running now, else the next; an end that is not after
 * the start is the next day's. */
function nightWindow(from: string, to: string, now: Date): { startAt: number; until: number } {
  const overnight = to <= from ? 1 : 0;
  // The first night that is not over: the one begun yesterday, today's, else tomorrow's.
  const day = [-1, 0].find((one) => at(now, one + overnight, to) > now.getTime()) ?? 1;
  return { startAt: at(now, day, from), until: at(now, day + overnight, to) };
}

const whenText = (time: number): string => new Date(time).toLocaleString('en-US', { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

const clockOf = (time: number): string => new Date(time).toTimeString().slice(0, 5);

const continueText = (resetsAt: number, isWaiting: boolean): string => (isWaiting ? `Continues at ${clockOf(resetsAt)}. Cancel` : `Continue at ${clockOf(resetsAt)}`);

/** What a row of the queue says under its text. */
function nightDetail({ agent, project, status, branch, detail, startAt, until }: NightItemView): string {
  const when = status === 'queued' ? `starts ${whenText(startAt)}, not after ${whenText(until)}` : (branch ?? status);
  return [agent, project, status === 'review' ? `branch ${when}` : when, detail].filter(Boolean).join(' · ');
}

const MORNING_KINDS: Readonly<Record<MorningRow['kind'], string>> = { done: 'Done', stopped: 'Stopped', review: 'To review' };

function countOf(value: number, one: string): string {
  const many = value === 1 ? one : `${one}s`;
  return `${value.toLocaleString('en-US')} ${many}`;
}

/** What an agent has handed over, waiting for review and stopped. */
function awayText(own: readonly Pick<NightItemView, 'status'>[]): string {
  const queued = own.filter((item) => item.status === 'queued' || item.status === 'running').length;
  const review = own.filter((item) => item.status === 'review').length;
  const stopped = own.filter((item) => item.status === 'failed' || item.status === 'missed').length;
  const failed = stopped ? `, ${stopped} stopped` : '';
  return `${queued} handed over, ${review} to review${failed}`;
}

const FAILED = new Set<unknown>(['FAILURE', 'ERROR']);

/** The open pull request whose checks failed, if any. */
const failedPullRequest = (pulls: readonly SessionPullRequest[]): SessionPullRequest | undefined => pulls.find((pr) => FAILED.has(pr.checks) && (pr.state ?? 'OPEN') === 'OPEN');

const AWAY_WORDS = {
  away: 'While you are away',
  handOver: 'Hand over tonight',
  handOverButton: 'Hand over',
  handOverNote: 'Each starts in a worktree and a branch of its own. Nothing is merged or pushed: in the morning you review the branches. A computer that sleeps starts nothing until it wakes.',
  noChoice: 'No open todo or plan item.',
  chooseOne: 'Choose at least one todo or item.',
  noAgent: 'No agent can start a session yet. Create or approve one in the Agents tab.',
  noProject: 'Add a project first: the work is handed over in a project.',
  startAt: 'Start at',
  notAfter: 'Not after',
  atOnce: 'At once',
  review: 'Branches to review',
  noReview: 'No branch waits for a review.',
  tonight: 'Tonight',
  noTonight: 'Nothing is handed over.',
  waits: 'Sessions that wait',
  noWaits: 'No session waits.',
  summary: 'Since the last summary',
  noSummary: 'Nothing to tell.',
  openSession: 'Open session',
  stopWaiting: 'Stop waiting',
  sent: 'Sent: the session has the failed checks and the comments.',
  week: 'This week',
  unknownPrices: ' (some prices are not known)',
  weekly: 'Weekly limit',
  weeklyLabel: 'Tokens a week',
  weeklyText: 'Input, output and cache writes since Monday. Over it, nothing you did not ask for starts with this agent, and your own starts warn you. What it uses in a project whose activity index is off is not counted. Empty is no limit.',
  noLimit: 'No limit',
  byDay: 'Stop automatic work by day at',
  byDayText: 'Percent of the usage. Scheduled tasks, the factory, the merge queue fixer and the night shift stop there; what you start never does. 0 is off.',
  byDayLabel: 'By day, percent',
  atNight: 'At night at',
  atNightText: '0 is off.',
  atNightLabel: 'At night, percent',
  nightHours: 'The night is from, to',
  nightBegins: 'Night begins',
  nightEnds: 'Night ends',
  unread: 'When the usage cannot be read',
  unreadStart: 'Start anyway, and tell me',
  unreadHold: 'Wait',
  morning: 'Morning summary',
  morningText: 'One notification with what was done, what stopped and what to review. No model is asked. Empty is off.',
  morningLabel: 'Time of the morning summary',
  queue: 'Night queue and waiting sessions',
};

export { nightWindow, whenText, clockOf, continueText, nightDetail, MORNING_KINDS, countOf, awayText, failedPullRequest, AWAY_WORDS };
