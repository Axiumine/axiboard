// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// since.ts — what happened in a project since the user's last visit to it, on any device: the sessions that finished, the
// pull requests that were opened and merged, the runs that failed, what was closed in the plan and what the factory did.
// To show it marks nothing as seen.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { CATALOG } from './catalog';
import { gapsIn, joinedView } from './gaps';
import type { PullItem, RepoPart, SourceName } from './sources';
import type { EndedJob, OpenJob } from './sources-factory';
import type { VisitsSource } from './sources-sessions';
import type { Action, Row, WidgetView } from './types';
import { fromSources, softSource } from './view-state';
import { countsFrom } from './visit';
import { jobsThatWait } from './what-waits';
import { agoText, clockText } from './when';
import type { WidgetDef, WidgetInput } from './widget';
import { isPullOf, openJob } from './widgets/factory';
import { isMerged, openMerged, openOf } from './widgets/forge';
import { openRun, runName } from './widgets/forge-runs';
import { iconOf, joined, timeIn, toldOf, type Told } from './widgets/forge-words';
import { closedIn, openPhase } from './widgets/plan';
import { nameOf } from './widgets/session-words';

/** Something that happened, and when. What it was comes first in its text: the end of a long one is cut. */
interface Happened { at: number; row: Omit<Row, 'meta'> }

const finished = (input: WidgetInput): Happened[] => (softSource(input, 'visits')?.finished ?? []).map(({ sessionId, title, at }) => ({
  at, row: { key: `session:${sessionId}`, icon: 'session', tone: 'good', text: `Finished: ${nameOf(title)}`, open: { op: 'open-session', id: sessionId } },
}));

/** The jobs whose pull request is told as theirs. One that was stopped or rejected left its own to the user. */
const jobsWithPull = (input: WidgetInput): (OpenJob | EndedJob)[] => {
  const { jobs, ended } = softSource(input, 'factory') ?? { jobs: [], ended: [] };
  return [...jobs, ...ended.filter(({ stage }) => stage === 'merged')];
};

const PULL_SIGNS = {
  opened: { icon: 'pull', tone: 'info', word: 'Opened' },
  merged: { icon: 'merge', tone: 'good', word: 'Merged' },
} as const;

/** A pull request, and what happened to it. */
interface PullEvent { pull: Pick<PullItem, 'service' | 'number' | 'title' | 'author'>; part: RepoPart<unknown>; what: keyof typeof PULL_SIGNS; at: number; open: Action }

function ofPull({ pull, part, what, at, open }: PullEvent, told: Told): Happened {
  const { service, number, title, author } = pull;
  const { icon, tone, word } = PULL_SIGNS[what];
  const detail = joined([told.repository && part.name, author]);
  return {
    at,
    row: {
      key: `${what}:${part.key}:${number}`, icon: iconOf(service, told, icon), tone, text: `${word} ${service === 'github' ? '#' : '!'}${number} ${title}`,
      ...(detail && { detail }), open,
    },
  };
}

/** The two lists are read apart: one that was merged may still stand among the open ones. */
function pullEvents(input: WidgetInput): Happened[] {
  const jobs = jobsWithPull(input);
  const mine = softSource(input, 'mine')?.parts ?? [];
  const open = softSource(input, 'pulls')?.parts ?? [];
  const told = toldOf([...mine, ...open]);
  const merged = mine.flatMap(part => part.items.filter(isMerged)
    .map((pull): PullEvent => ({ pull, part, what: 'merged', at: timeIn(pull.mergedAt), open: openMerged(pull) })));
  const gone = new Set(merged.map(({ pull, part }) => `${part.key}:${pull.number}`));
  const opened = open.flatMap(part => part.items.filter(({ number }) => !gone.has(`${part.key}:${number}`))
    .map((pull): PullEvent => ({ pull, part, what: 'opened', at: timeIn(pull.createdAt), open: openOf(pull) })));
  return [...merged, ...opened].filter(({ pull, part }) => !jobs.some(job => isPullOf(job, part, pull.number))).map(one => ofPull(one, told));
}

function runEvents(input: WidgetInput): Happened[] {
  const parts = softSource(input, 'runs')?.parts ?? [];
  const told = toldOf(parts);
  return parts.flatMap(part => part.items.filter(({ verdict }) => verdict === 'failed').map((run): Happened => {
    const detail = joined([told.repository && part.name, run.title]);
    const where = run.branch ? ` on ${run.branch}` : '';
    return {
      at: timeIn(run.startedAt) + (run.took ?? 0),
      row: {
        key: `run:${part.key}:${run.id}`, icon: iconOf(run.service, told, 'cross'), tone: 'bad',
        text: `Failed: ${runName(run)}${where}`, ...(detail && { detail }), open: openRun(run),
      },
    };
  }));
}

function planEvents(input: WidgetInput): Happened[] {
  const plan = softSource(input, 'plan');
  return (plan ? closedIn(plan) : []).map(({ key, phase, text, isPhase, at }) => ({
    at, row: { key, icon: isPhase ? 'phase' : 'check', tone: 'good', text: `${isPhase ? 'Phase done' : 'Done'}: ${text}`, open: openPhase(phase) },
  }));
}

/** What came of a job that is over, or what it waits for now. */
function jobText({ stage, title, prNumber }: Pick<OpenJob | EndedJob, 'stage' | 'title' | 'prNumber'>): Pick<Row, 'icon' | 'tone' | 'text'> {
  const pull = prNumber === undefined ? '' : `#${prNumber} `;
  switch (stage) {
    case 'merged': return { icon: 'merge', tone: 'good', text: `Factory merged ${pull}${title}` };
    case 'rejected': return { icon: 'cross', tone: 'bad', text: `Factory rejected ${title}` };
    case 'stopped': return { icon: 'cross', tone: 'bad', text: `Factory stopped ${title}` };
    case 'pr-ready': return pull ? { icon: 'pull', tone: 'info', text: `Factory opened ${pull}${title}` } : { icon: 'branch', tone: 'info', text: `Factory finished ${title}` };
    default: return { icon: 'question', tone: 'warn', text: `Factory needs you: ${title}` };
  }
}

function factoryEvents(input: WidgetInput): Happened[] {
  const { jobs, ended } = softSource(input, 'factory') ?? { jobs: [], ended: [] };
  const told = [...jobsThatWait(jobs).map(job => ({ job, at: job.since ?? 0 })), ...ended.map(job => ({ job, at: job.at }))];
  return told.map(({ job, at }) => ({ at, row: { key: `job:${job.id}`, ...jobText(job), open: openJob(job) } }));
}

/** What happened after `sinceAt`, the latest first; with null, in the last 24 hours. */
function sinceOf(input: WidgetInput, sinceAt: number | null): Row[] {
  const { now } = input;
  const from = countsFrom(sinceAt, now);
  return [...finished(input), ...pullEvents(input), ...runEvents(input), ...planEvents(input), ...factoryEvents(input)]
    .filter(({ at }) => at > from).sort((a, b) => b.at - a.at).map(({ at, row }) => ({ ...row, meta: agoText(at, now) }));
}

/** What there is besides the sessions, each of which it does without. */
const REST = ['pulls', 'mine', 'runs', 'plan', 'factory'] as const satisfies readonly SourceName[];
/** These are read on the computer, at once. */
const AT_ONCE = ['plan', 'factory'] as const satisfies readonly SourceName[];

function sinceView({ sinceAt }: VisitsSource, input: WidgetInput): WidgetView {
  if (AT_ONCE.some(name => !input.sources[name])) return { state: 'loading' };
  const rows = sinceOf(input, sinceAt);
  const gaps = gapsIn(input, REST);
  if (sinceAt === null) return joinedView({ rows, none: 'Nothing new in the last 24 hours', note: 'Last 24 hours' }, gaps);
  const when = clockText(sinceAt, input.now);
  return joinedView({ rows, none: `Nothing new since ${when}`, count: `last here ${when}` }, gaps);
}

const since: WidgetDef = {
  ...CATALOG.since,
  sources: ['visits', ...REST],
  shape: 'rows',
  view: input => fromSources(input, ['visits'], ({ visits }) => sinceView(visits, input)),
};

export { since, sinceOf };
