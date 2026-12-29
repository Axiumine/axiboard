// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import {
  cardChips,
  cardNotes,
  clipReason,
  columnsOf,
  factoryCardText,
  formatAge,
  isLocalReady,
  issueNumberOf,
  jobCostText,
  localMergeHint,
  needsYou,
  prOfJob,
  prReady,
  queuedNote,
  readyGroupLabel,
  rejectedReason,
  reportGroups,
  REPORT_SEEN,
  sourceLine,
  stageLabelOf,
  superviseLabel,
  waitingCount,
  type CardChip,
  type ReportGroup,
} from './factory-board-model';
import { COMPOSERS, MODE_OF, ROW_ACTION_LABELS, SPEC_HELP, isSpecReview, questionOf, reasonOf, rowActions, type ComposerMode, type RowAction } from './factory-job-actions';
import type { FactoryAutonomyDto, FactoryJobDto, FactoryRemoteAction, FactoryStateDto } from './remote/dto-factory';

// The jobs of the Factory tab as the screen draws them: the report of what happened while the user was away, what waits for the
// user, and the board by stage. Every word and rule is the desktop's (@axiboard/shared/factory-*); this only reads the phone's job
// (FactoryJobDto) into rows. Pure: components/factory/FactoryJobsSection.tsx draws it.

/** How many finished jobs a column shows before the user asks for the others. */
const DONE_SHOWN = 10;

/** One job of the board, as a row of the list. */
type JobRow = {
  id: string;
  /** Where the job came from: "Plan", "Issue #12". */
  source: string;
  title: string;
  stage: string;
  risk: string | null;
  round: string | null;
  /** A rejected job's reason, on one line. */
  reason: string | null;
  /** Why a queued job waits, when nothing else says so. */
  waiting: string | null;
  chips: CardChip[];
  cost: string;
  age: string;
  pr: string | null;
  active: boolean;
};

/** The facts the rules of a queued job's note read of the state. */
const queueState = (state: FactoryStateDto) => ({
  startedToday: state.startedToday,
  running: state.running,
  paused: state.paused,
  settings: { dailyJobs: state.dailyJobs, concurrency: state.concurrency },
});

/** What a screen reader says of a row of the board: all that the row draws, in the order it draws it. */
function jobLabel(row: JobRow): string {
  const parts = [row.title, row.source, row.stage, row.risk, row.round, row.reason, row.waiting, ...row.chips.map((chip) => chip.text), row.cost, row.age, row.pr, row.active ? 'Active' : null];
  return parts.filter(Boolean).join('. ');
}

function jobRow(job: FactoryJobDto, state: FactoryStateDto, now: number): JobRow {
  const { risk, round } = cardNotes(job);
  const reason = rejectedReason(job);
  const pr = prOfJob(job);
  return {
    id: job.id,
    source: sourceLine(job.source, issueNumberOf(job.itemKey)),
    title: job.title,
    stage: stageLabelOf(job),
    risk,
    round,
    reason: reason === null ? null : clipReason(reason),
    waiting: queuedNote(job, queueState(state)),
    chips: cardChips(job),
    cost: jobCostText(job),
    age: formatAge(job.updatedAt, now),
    pr: pr ? `PR #${pr.number}` : null,
    active: job.active,
  };
}

/** A column of the board: its jobs, the finished ones cut to the last few, and how many were left out. */
type BoardColumn = { key: string; label: string; rows: JobRow[]; more: number };

/** The board's columns that have a job, in the order of the pipeline. A job waiting for the user is in the inbox as well as here only once ready. */
function boardOf(state: FactoryStateDto, now: number, showAll = false): BoardColumn[] {
  return columnsOf(state.jobs)
    .filter((column) => column.jobs.length > 0)
    .map((column) => {
      const cut = column.key === 'done' && !showAll ? column.jobs.slice(0, DONE_SHOWN) : column.jobs;
      return { key: column.key, label: column.label, rows: cut.map((job) => jobRow(job, state, now)), more: column.jobs.length - cut.length };
    });
}

/** A button of a job in the inbox: what it is called, and what it does (a request now, or words to ask for first). */
type RowButton = { action: RowAction; label: string; mode: ComposerMode | null };

/** A job that waits for the user, with what it asks and the buttons that fit it. */
type InboxRow = {
  id: string;
  source: string;
  title: string;
  reason: string;
  question: string | undefined;
  /** For a job with no pull request: where its branch is and the command that merges it. */
  merge: { text: string; command: string } | null;
  specReview: boolean;
  buttons: RowButton[];
  pr: { number: number; url?: string } | null;
};

function inboxRow(job: FactoryJobDto): InboxRow {
  return {
    id: job.id,
    source: sourceLine(job.source, issueNumberOf(job.itemKey)),
    title: job.title,
    reason: reasonOf(job),
    question: questionOf(job),
    merge: isLocalReady(job) ? localMergeHint(job) : null,
    specReview: isSpecReview(job),
    buttons: rowActions(job).map((action) => ({ action, label: ROW_ACTION_LABELS[action], mode: MODE_OF[action] ?? null })),
    pr: prOfJob(job) ?? null,
  };
}

/** A part of the inbox: the jobs that need an answer or a decision, or the ones that are ready for review. */
type InboxPart = { key: 'needs' | 'ready'; label: string; rows: InboxRow[] };

function inboxOf(jobs: readonly FactoryJobDto[]): InboxPart[] {
  const needs = needsYou(jobs);
  const ready = prReady(jobs);
  return [
    { key: 'needs' as const, label: 'Needs you', rows: needs.map(inboxRow) },
    { key: 'ready' as const, label: readyGroupLabel(ready), rows: ready.map(inboxRow) },
  ].filter((part) => part.rows.length > 0);
}

/** The report card: its groups (nothing left out but the empty ones) and its buttons; null when nothing happened. */
function reportOf(state: FactoryStateDto): ReportGroup[] | null {
  if (!state.report) return null;
  const groups = reportGroups(state.report, state.jobs);
  return groups.length > 0 ? groups : null;
}

/** What the user is writing to a job: the box of words, with what it is called, its button and its help. */
type Composer = { title: string; confirm: string; message: string | undefined; destructive: boolean };

function composerOf(mode: ComposerMode): Composer {
  const { label, submit } = COMPOSERS[mode];
  return { title: label, confirm: submit, message: mode === 'changes' ? SPEC_HELP : undefined, destructive: mode === 'reject' };
}

/** Words are needed to answer, send feedback, ask for changes or reject, as on the desktop. */
const hasWords = (text: string): boolean => text.trim() !== '';

/** The request for what the user said to a job; it names the stage the phone saw, so a job that moved on is left alone. */
function wordsRequest(job: Pick<FactoryJobDto, 'id' | 'stage'>, mode: ComposerMode, text: string): FactoryRemoteAction {
  const stage = job.stage;
  if (mode === 'answer') return { op: 'job', jobId: job.id, action: { op: 'answer', text }, stage };
  if (mode === 'reject') return { op: 'job', jobId: job.id, action: { op: 'reject', reason: text }, stage };
  return { op: 'job', jobId: job.id, action: { op: 'feedback', text }, stage };
}

/** The request a button of the inbox sends at once, or null for a button that asks for words first. */
function buttonRequest(job: Pick<FactoryJobDto, 'id' | 'stage'>, action: RowAction): FactoryRemoteAction | null {
  return action === 'approve-spec' || action === 'retry' ? directRequest(job, action) : null;
}

/** The request for a button that takes no words (approve the spec, retry, stop). */
function directRequest(job: Pick<FactoryJobDto, 'id' | 'stage'>, op: 'approve-spec' | 'retry' | 'stop'): FactoryRemoteAction {
  return { op: 'job', jobId: job.id, action: { op }, stage: job.stage };
}

/** The seen button's request. */
const SEEN: FactoryRemoteAction = { op: 'seen' };

/** The step down to the pull request: it names the level the phone saw, when the state says it, so a level that moved on is left alone. */
const superviseAction = (from: FactoryAutonomyDto | undefined): FactoryRemoteAction => ({ op: 'autonomy', ...(from === undefined ? {} : { from }), to: 'pr' });

/** The jobs the state has no job for are not listed: `find` a job of the state by its id. */
function jobById(state: FactoryStateDto, id: string | null): FactoryJobDto | undefined {
  return id === null ? undefined : state.jobs.find((job) => job.id === id);
}

/** The count after the Factory tab's name: the jobs that wait for the user (a question, a decision, a branch or pull request to merge); nothing for none, or for a factory that is off. */
function waitingMeta(state: FactoryStateDto | undefined): string | undefined {
  const count = state?.enabled ? waitingCount(state.jobs) : 0;
  return count > 0 ? String(count) : undefined;
}

/** The Overview's Factory row: how many jobs need the user and how many are ready; nothing while the factory is off. */
function overviewLine(state: FactoryStateDto | undefined): string | null {
  return state?.enabled ? factoryCardText(state.jobs) : null;
}

type ReportButton = { label: string; request: FactoryRemoteAction };

/**
 * The buttons of the report: Got it, and the step down to the pull request for a project that merges alone. Only a computer that has
 * the whole tab takes them (an older one refuses both ops), so the reduced tab draws the report as lines.
 */
function reportButtons(full: boolean, state: Pick<FactoryStateDto, 'level' | 'autonomy'>): ReportButton[] {
  if (!full) return [];
  const supervise = superviseLabel(state.level);
  return [{ label: REPORT_SEEN, request: SEEN }, ...(supervise === null ? [] : [{ label: supervise, request: superviseAction(state.autonomy) }])];
}

export type { JobRow, BoardColumn, RowButton, InboxRow, InboxPart, Composer, ReportButton };
export { DONE_SHOWN, jobLabel, jobRow, boardOf, inboxRow, inboxOf, reportOf, composerOf, hasWords, wordsRequest, buttonRequest, directRequest, SEEN, jobById, waitingMeta, overviewLine, reportButtons };
