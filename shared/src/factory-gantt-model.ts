// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Gantt view's model: for each job the bars of the stages it went through (as long as they really took), the stages
// it still has to go through (equal slots, planned), and the time axis they share. It reads a job of the desktop's state or of
// the phone's (a job that carries no creation time starts when it was last updated). Shared with the phone app (@axiboard/shared).
import type { FactoryStage, StageSpan } from './factory-types';
import { STAGE_LABELS } from './factory-labels';
import { FINAL_STAGES } from './factory-board-model';

/** What the model reads of a job. */
interface GanttJob {
  seq: number;
  stage: FactoryStage;
  resumeStage?: FactoryStage;
  stages?: readonly StageSpan[];
  createdAt?: string;
  updatedAt: string;
  endedAt?: string;
}

/** The stages a job goes through to the pull request, in order. */
const PIPELINE: readonly FactoryStage[] = ['queued', 'intake', 'spec', 'build', 'gate', 'review', 'approve', 'pr-ready'];

/** The most slots a job can have left (a queued job has every stage but the first). */
const PLANNED_SLOTS = PIPELINE.length - 1;

/** The axis is at least this long, so the first minute of the first job does not fill the whole width. */
const MIN_AXIS_MS = 60 * 1000;
const TICKS = 4;
/** A real bar is at least this share of the axis, so a stage of seconds on an axis of an hour is still a bar and not a speck. */
const MIN_SPAN = 0.04;
/** A real bar shows its name only when it is at least this share of the axis; a narrower one keeps its colour and its title. */
const LABEL_SPAN = 0.15;
/** The axis never reaches back further than this, and a finished job is drawn only if it ended within it: jobs are never pruned, and weeks of history would shrink today's stages to specks. */
const WINDOW_MS = 24 * 60 * 60 * 1000;
/** The most finished jobs drawn (the newest); the jobs that are not over are all drawn. */
const FINISHED_SHOWN = 10;

type BarKind = 'done' | 'running' | 'planned';

interface GanttBar {
  key: string;
  stage: FactoryStage;
  kind: BarKind;
  label: string;
  /** Whether the bar is wide enough to write its name in (a planned slot always is). */
  labelled: boolean;
  /** Done and running bars: where it starts and how long it is, as fractions of the axis. */
  from: number;
  span: number;
  /** Planned bars: which slot after the axis. */
  slot: number;
  title: string;
}

interface GanttRow<J extends GanttJob = GanttJob> {
  job: J;
  running: boolean;
  bars: GanttBar[];
}

interface GanttTick {
  at: number;
  label: string;
}

interface GanttModel<J extends GanttJob = GanttJob> {
  rows: GanttRow<J>[];
  ticks: GanttTick[];
  /** The slots the planned stages need to the right of now: those of the row with the most left, none when no row has any. */
  slots: number;
}

const time = (iso: string): number => Date.parse(iso);

/** A length of time as people say it: under 1m, 5m, 2h 10m, 3d. */
function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60000);
  if (Number.isNaN(minutes) || minutes < 1) return 'under 1m';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 === 0 ? `${hours}h` : `${hours}h ${minutes % 60}m`;
  return hours % 24 === 0 ? `${hours / 24}d` : `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

const isOver = (job: GanttJob): boolean => FINAL_STAGES.includes(job.stage);

/** The spans of a job; a job saved before the spans existed starts from its creation, in the stage it is in. */
/** When the job was made: a job that does not say starts when it was last updated. */
const createdOf = (job: GanttJob): string => job.createdAt ?? job.updatedAt;

function spansOf(job: GanttJob): readonly StageSpan[] {
  return job.stages ?? [{ stage: job.stage, startedAt: createdOf(job) }];
}

/** When a span ends: the running one of a job that is not over grows to now. */
function endOf(job: GanttJob, span: StageSpan, now: number): number {
  if (span.endedAt !== undefined) return time(span.endedAt);
  return isOver(job) ? time(job.endedAt ?? job.updatedAt) : now;
}

/** The stage of the pipeline the job is at, or null when it has no stages left to plan. */
function pipelineStage(job: GanttJob): FactoryStage | null {
  if (isOver(job) || job.stage === 'merging') return null;
  if (PIPELINE.includes(job.stage)) return job.stage;
  const back = [
    job.resumeStage,
    ...spansOf(job)
      .map((span) => span.stage)
      .reverse(),
  ];
  return back.find((stage): stage is FactoryStage => stage !== undefined && PIPELINE.includes(stage)) ?? null;
}

/** The stages a job still has to go through to the pull request. */
function plannedStages(job: GanttJob): readonly FactoryStage[] {
  const at = pipelineStage(job);
  return at === null ? [] : PIPELINE.slice(PIPELINE.indexOf(at) + 1);
}

function realBars(job: GanttJob, now: number, axis: { start: number; total: number }): GanttBar[] {
  const { start, total } = axis;
  // A bar that ended before the window is not drawn, one that began before it starts at its edge (its title keeps the whole time).
  const inWindow = spansOf(job)
    .map((span, index) => ({ span, index }))
    .filter(({ span }) => endOf(job, span, now) >= start);
  return inWindow.map(({ span, index }) => {
    const whole = time(span.startedAt);
    const from = Math.max(whole, start);
    const to = Math.max(endOf(job, span, now), from);
    const running = span.endedAt === undefined && !isOver(job);
    return {
      key: `${index}-${span.stage}`,
      stage: span.stage,
      kind: running ? 'running' : 'done',
      label: STAGE_LABELS[span.stage],
      labelled: true,
      from: (from - start) / total,
      span: (to - from) / total,
      slot: 0,
      title: `${STAGE_LABELS[span.stage]}: ${formatDuration(to - whole)}${running ? ' so far' : ''}`,
    };
  });
}

/**
 * The real bars of a row made readable: none is narrower than MIN_SPAN, none overlaps the one before (a bar that would is
 * pushed after it, and, when that runs past now, the earlier ones are pulled back), and only a wide one carries its name.
 * The title of each bar keeps the real time.
 */
function readable(bars: GanttBar[]): GanttBar[] {
  const wide = bars.map((bar) => ({ ...bar, span: Math.max(bar.span, MIN_SPAN) }));
  let end = 0;
  for (const bar of wide) {
    bar.from = Math.max(bar.from, end);
    end = bar.from + bar.span;
  }
  let limit = 1;
  for (const bar of [...wide].reverse()) {
    bar.from = Math.max(0, Math.min(bar.from, limit - bar.span));
    limit = bar.from;
  }
  return wide.map((bar) => ({ ...bar, labelled: bar.span >= LABEL_SPAN }));
}

function plannedBars(job: GanttJob): GanttBar[] {
  return plannedStages(job).map((stage, slot) => ({
    key: `planned-${stage}`,
    stage,
    kind: 'planned',
    label: STAGE_LABELS[stage],
    labelled: true,
    from: 0,
    span: 0,
    slot,
    title: `${STAGE_LABELS[stage]}: still to come`,
  }));
}

/** Running jobs first, then the finished ones; the newest first in each. */
function byRecency(a: GanttJob, b: GanttJob): number {
  return Number(isOver(a)) - Number(isOver(b)) || time(createdOf(b)) - time(createdOf(a)) || b.seq - a.seq;
}

/** The jobs the view draws: every one that is not over, and the newest finished ones that ended within the window. */
function shownJobs<J extends GanttJob>(jobs: readonly J[], now: number): J[] {
  const endedAt = (job: GanttJob): number => time(job.endedAt ?? job.updatedAt);
  const finished = jobs
    .filter((job) => isOver(job) && now - endedAt(job) <= WINDOW_MS)
    .sort((a, b) => endedAt(b) - endedAt(a))
    .slice(0, FINISHED_SHOWN);
  return [...jobs.filter((job) => !isOver(job)), ...finished];
}

/** When the first job drawn was created, but not before the window starts; `now` when there is none. */
function axisStart(jobs: readonly GanttJob[], now: number): number {
  return Math.max(now - WINDOW_MS, Math.min(now, ...jobs.map((job) => time(createdOf(job)))));
}

/** The marks of the axis: from the start of the window to now. */
function ticksOf(total: number): GanttTick[] {
  return Array.from({ length: TICKS + 1 }, (_, i) => ({
    at: i / TICKS,
    label: i === TICKS ? 'now' : `${formatDuration(total - (i / TICKS) * total)} ago`,
  }));
}

/** The rows and the axis of the Gantt view, drawn at `now`. */
function ganttModel<J extends GanttJob>(jobs: readonly J[], now: number): GanttModel<J> {
  const shown = shownJobs(jobs, now);
  const start = axisStart(shown, now);
  const total = Math.max(now - start, MIN_AXIS_MS);
  // Not toSorted: the phone's engine does not have it.
  const rows = [...shown].sort(byRecency).map((job) => ({
    job,
    running: !isOver(job),
    bars: [...readable(realBars(job, now, { start, total })), ...plannedBars(job)],
  }));
  const slots = Math.max(0, ...rows.map((row) => row.bars.filter((bar) => bar.kind === 'planned').length));
  return { rows, ticks: ticksOf(total), slots };
}

export { PIPELINE, PLANNED_SLOTS, formatDuration, plannedStages, ganttModel };
export type { BarKind, GanttBar, GanttJob, GanttRow, GanttTick, GanttModel };
