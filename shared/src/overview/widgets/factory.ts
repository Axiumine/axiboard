// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// widgets/factory.ts — the widgets of the project's software factory: what waits for the user, the board in numbers, the
// jobs that run, how it goes on, and what it did since the user last looked at its tab.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { formatCost, isLocalReady, jobCostText, needsYou, prReady, queuedNote, reportGroups, stageLabelOf, type ReportGroup } from '../../factory-board-model';
import { isSpecReview, type AskPlace } from '../../factory-job-actions';
import { autonomyInfo, REASON_LABELS } from '../../factory-labels';
import { RUN_TEXT, runChips, runHeadline } from '../../factory-run-text';
import { CATALOG } from '../catalog';
import { costText } from '../cost';
import type { RepoPart } from '../sources';
import type { FactorySource, OpenJob } from '../sources-factory';
import type { Action, Figure, IconName, Row, RowButton, Tone, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { jobsThatWait } from '../what-waits';
import { agoText, clockText } from '../when';
import type { WidgetDef } from '../widget';
import { numberText } from './git-words';
import { countOf } from './session-words';

const FACTORY = { op: 'open-tab', tab: 'factory' } as const;
const openJob = ({ id }: { id: string }, at?: AskPlace): Action => ({ op: 'open-job', jobId: id, ...(at && { at }) });

/** Whether a pull request is that of a job: by its address, which names the repository, or by the folder it was read from. */
function isPullOf({ prNumber, prUrl = '', folder }: Pick<OpenJob, 'prNumber' | 'prUrl' | 'folder'>, { key, repoPath }: Pick<RepoPart<unknown>, 'key' | 'repoPath'>, number: number): boolean {
  if (prNumber !== number) return false;
  return (
    prUrl
      .replace(/^https?:\/\//, '')
      .toLowerCase()
      .startsWith(`${key}/`) || folder === repoPath
  );
}

/** “2 pull requests ready”: a job without one has a branch to merge by hand. */
function readyText(jobs: readonly OpenJob[], pull: string): string {
  const branches = jobs.filter(isLocalReady).length;
  if (branches === jobs.length) return `${numberText(branches)} ${branches === 1 ? 'branch' : 'branches'} ready`;
  return branches ? `${numberText(jobs.length)} ready for you` : `${countOf(jobs.length, pull)} ready`;
}

/** The cost of a job in the words of the board. */
const costOf = ({ costUsd, hasUnmeasured }: OpenJob): string => jobCostText({ costUsd, runs: hasUnmeasured ? [{ costUsd: 0, costNotMeasured: true }] : [] });

function lineView({ jobs, board, running }: FactorySource): WidgetView {
  const waiting = needsYou(jobs);
  const ready = prReady(jobs);
  if (!jobs.length && !board.some(({ count }) => count)) return { state: 'empty', text: 'No jobs' };
  const parts = [waiting.length && `${countOf(waiting.length, 'job')} ${waiting.length === 1 ? 'needs' : 'need'} you`, ready.length && readyText(ready, 'PR')].filter(Boolean);
  const row: Row = {
    key: 'jobs',
    icon: 'job',
    text: parts.join(' · ') || 'Nothing needs you',
    ...(waiting.length > 0 ? { tone: 'warn' } : ready.length > 0 && { tone: 'good' }),
    ...(running > 0 && { detail: `${numberText(running)} running` }),
    open: FACTORY,
  };
  return { state: 'ready', body: { kind: 'rows', rows: [row] } };
}

const factory: WidgetDef = {
  ...CATALOG.factory,
  sources: ['factory'],
  shape: 'rows',
  view: (input) => fromSources(input, ['factory'], ({ factory: source }) => lineView(source)),
};

/** The jobs that wait for the user are in no column: their number is apart, beside the title. */
function boardView({ jobs, board: columns, running }: FactorySource): WidgetView {
  const waiting = needsYou(jobs).length;
  if (!waiting && !columns.some(({ count }) => count)) return { state: 'empty', text: 'No jobs yet' };
  const figures = columns.map(({ key, label, count, first }): Figure => ({
    key,
    value: numberText(count),
    label,
    open: FACTORY,
    ...(first.length > 0 && { items: first.map((job) => ({ key: job.id, text: job.title, open: openJob(job) })) }),
  }));
  const count = [`${numberText(running)} running`, waiting && `${numberText(waiting)} ${waiting === 1 ? 'needs' : 'need'} you`].filter(Boolean).join(' · ');
  return { state: 'ready', body: { kind: 'figures', figures }, count };
}

const board: WidgetDef = {
  ...CATALOG.board,
  sources: ['factory'],
  shape: 'figures',
  view: (input) => fromSources(input, ['factory'], ({ factory: source }) => boardView(source)),
};

/** What a job asks, and the button of its kind. */
interface Ask {
  icon: IconName;
  tone: Tone;
  detail: string;
  lines?: number;
  button: RowButton;
}

/** The lines of what an agent wrote that a card shows at most. */
const MOST_LINES = 3;
const REASONS: ReadonlyMap<string, string> = new Map(Object.entries(REASON_LABELS));

/** The reason a job stopped for. One that this version does not know is told as it is. */
function reasonOf({ humanReason, asks }: OpenJob): string {
  const reason = humanReason ? (REASONS.get(humanReason) ?? humanReason) : 'It needs you';
  return asks ? `${reason}: ${asks}` : reason;
}

function askOf(job: OpenJob): Ask {
  const open = (label: string, at?: AskPlace): RowButton => ({ label, action: openJob(job, at) });
  const { stage, asks, folder, prNumber } = job;
  if (stage === 'needs-info') return { icon: 'question', tone: 'warn', detail: asks || 'It has a question for you', lines: MOST_LINES, button: open('Answer', 'answer') };
  if (isSpecReview(job)) return { icon: 'note', tone: 'warn', detail: 'The spec waits for your approval', button: open('Read spec', 'spec') };
  if (stage !== 'pr-ready') return { icon: 'cross', tone: 'bad', detail: reasonOf(job), lines: MOST_LINES, button: open('Open') };
  if (prNumber === undefined || folder === undefined) return { icon: 'branch', tone: 'good', detail: `Branch ready · ${costOf(job)}`, button: open('Open') };
  return { icon: 'pull', tone: 'good', detail: `Pull request ready · ${costOf(job)}`, button: { label: 'Open PR', action: { op: 'open-pull-request', repoPath: folder, number: prNumber } } };
}

function needRow(job: OpenJob, now: number): Row {
  const { button, ...ask } = askOf(job);
  const when = agoText(job.since, now);
  return { key: job.id, text: job.title, ...ask, ...(when && { meta: when }), open: openJob(job), buttons: [button] };
}

const fneeds: WidgetDef = {
  ...CATALOG.fneeds,
  sources: ['factory'],
  shape: 'rows',
  view: (input) =>
    fromSources(input, ['factory'], ({ factory: { jobs } }) => {
      const rows = jobsThatWait(jobs).map((job) => needRow(job, input.now));
      if (!rows.length) return { state: 'empty', text: 'The factory needs nothing' };
      return { state: 'ready', body: { kind: 'rows', rows }, count: numberText(rows.length) };
    }),
};

/** One in its stage while nothing of it runs waits for something: when it is known, it is told. */
function runningRow(job: OpenJob, { paused, running, concurrency, today }: FactorySource, now: number): Row {
  const when = agoText(job.since, now);
  const waits = queuedNote(job, { startedToday: today.started, running, paused, settings: { dailyJobs: today.most, concurrency } });
  return {
    key: job.id,
    icon: job.active ? 'play' : 'clock',
    tone: job.active ? 'busy' : 'neutral',
    text: job.title,
    ...(waits && { detail: waits, lines: 1 }),
    state: [stageLabelOf(job), when, costOf(job)].filter(Boolean).join(' · '),
    open: openJob(job),
  };
}

const fjobs: WidgetDef = {
  ...CATALOG.fjobs,
  sources: ['factory'],
  shape: 'rows',
  view: (input) =>
    fromSources(input, ['factory'], ({ factory: source }) => {
      const rows = source.jobs.filter(({ isRunning }) => isRunning).map((job) => runningRow(job, source, input.now));
      if (!rows.length) return { state: 'empty', text: 'No jobs running' };
      return { state: 'ready', body: { kind: 'rows', rows }, count: numberText(rows.length) };
    }),
};

/** What the CLIs told that the runs cost; a run without a cost has no price to name, only that there is more. */
const spentText = (usd: number, unmeasured: number): string => costText({ cli: 'claude', usd, billing: 'own', unpriced: unmeasured ? ['not measured'] : [] });

/** The spending of today against its cap or, without one, the jobs that started. From midnight on it is another day. */
function todayRow({ today: { started, most, spending, until } }: FactorySource, now: number): Row {
  const isOver = now >= until;
  if (!spending) {
    const jobs = isOver ? 0 : started;
    return { key: 'today', icon: 'job', text: `${jobs} of ${countOf(most, 'job')} today`, share: jobs / most, open: FACTORY };
  }
  const { usd, unmeasured } = isOver ? { usd: 0, unmeasured: 0 } : spending;
  return {
    key: 'today',
    icon: 'money',
    text: `${spentText(usd, unmeasured)} of ${formatCost(spending.cap)} today`,
    share: usd / spending.cap,
    ...(unmeasured > 0 && { detail: `The cost of ${countOf(unmeasured, 'run')} is not measured` }),
    open: FACTORY,
  };
}

function modeView(source: FactorySource, now: number): WidgetView {
  const { paused, pausedWhy, quota, waitingFor, resources, running, concurrency, autonomy } = source;
  const chips = runChips({ paused, pausedWhy, quota, waitingFor, resources });
  const { code, name, description } = autonomyInfo(autonomy);
  const why = chips.map((chip) => chip.why ?? chip.title).find(Boolean);
  const goesOn: Pick<Row, 'icon' | 'tone'> = { icon: 'play', tone: running ? 'busy' : 'neutral' };
  const state: Row = {
    key: 'state',
    ...(chips.length ? { icon: 'pause', tone: 'warn' } : goesOn),
    text: runHeadline(chips, running, concurrency),
    ...(why && { detail: why }),
    buttons: [{ label: paused ? RUN_TEXT.resume : RUN_TEXT.pause, action: { op: 'factory', do: paused ? 'resume' : 'pause' } }],
  };
  const level: Row = { key: 'level', icon: 'shield', text: `${code} · ${name}`, detail: description, open: FACTORY };
  return { state: 'ready', body: { kind: 'rows', rows: [state, todayRow(source, now), level] } };
}

const fmode: WidgetDef = {
  ...CATALOG.fmode,
  sources: ['factory'],
  shape: 'rows',
  view: (input) => fromSources(input, ['factory'], ({ factory: source }) => modeView(source, input.now)),
};

interface GroupSign {
  icon: IconName;
  tone: Tone;
  words: (count: number) => string;
}

/** The groups of the tab's report by their names; the only other one is that of the jobs that are ready, named by what they have. */
const GROUPS: ReadonlyMap<string, GroupSign> = new Map<string, GroupSign>([
  ['Merged', { icon: 'merge', tone: 'good', words: () => 'merged' }],
  ['Needs you', { icon: 'question', tone: 'warn', words: (count) => (count === 1 ? 'needs you' : 'need you') }],
  ['Stopped', { icon: 'cross', tone: 'bad', words: () => 'stopped' }],
  ['Decided alone', { icon: 'check', tone: 'neutral', words: () => 'decided alone' }],
  ['Went on by itself', { icon: 'play', tone: 'neutral', words: () => 'went on alone' }],
]);

function readySign(jobs: readonly OpenJob[]): Pick<Row, 'icon' | 'tone' | 'text' | 'meta'> {
  const number = jobs.length === 1 ? jobs.at(0)?.prNumber : undefined;
  return { icon: 'pull', tone: 'info', text: readyText(jobs, 'pull request'), ...(number !== undefined && { meta: `#${number}` }) };
}

/** One line for what happened to some jobs: one job alone opens, more are in the tab. */
function reportRow({ label, rows }: ReportGroup, jobs: readonly OpenJob[]): Row {
  const group = GROUPS.get(label);
  const ids = new Set(rows.map(({ jobId }) => jobId));
  const sign = group ? { icon: group.icon, tone: group.tone, text: `${numberText(rows.length)} ${group.words(rows.length)}` } : readySign(jobs.filter(({ id }) => ids.has(id)));
  const alone = rows.length === 1 ? rows.at(0) : undefined;
  // In the text, as a narrow card leaves a detail out.
  const names = rows.map(({ title, note }) => (note ? `${title}: ${note}` : title)).join(', ');
  return { key: label, ...sign, text: `${sign.text} · ${names}`, open: alone ? openJob({ id: alone.jobId }) : FACTORY };
}

function reportView({ report, jobs }: FactorySource, now: number): WidgetView {
  const rows = report
    ? reportGroups(report, jobs)
        .filter(({ uncounted }) => !uncounted)
        .map((group) => reportRow(group, jobs))
    : [];
  if (!report || !rows.length) return { state: 'empty', text: 'Nothing new since your last look' };
  return { state: 'ready', body: { kind: 'rows', rows }, count: `since ${clockText(Date.parse(report.since), now)}` };
}

/** It only reads what is new: the user has looked when the Factory tab says so. */
const freport: WidgetDef = {
  ...CATALOG.freport,
  sources: ['factory'],
  shape: 'rows',
  view: (input) => fromSources(input, ['factory'], ({ factory: source }) => reportView(source, input.now)),
};

export { board, factory, fjobs, fmode, fneeds, freport, isPullOf, needRow, openJob };
