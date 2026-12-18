// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Gantt view's model: for each job the bars of the stages it went through (as long as they really took), the stages
// it still has to go through (equal slots, planned), and the time axis they share.
import type { FactoryJobView, FactoryStage, StageSpan } from '../../../common/factory/types';
import { STAGE_LABELS } from './labels';
import { FINAL_STAGES } from './model';

/** The stages a job goes through to the pull request, in order. */
export const PIPELINE: readonly FactoryStage[] = ['queued', 'intake', 'spec', 'build', 'gate', 'review', 'approve', 'pr-ready'];

/** The most slots a job can have left (a queued job has every stage but the first). */
export const PLANNED_SLOTS = PIPELINE.length - 1;

/** The axis is at least this long, so the first minute of the first job does not fill the whole width. */
const MIN_AXIS_MS = 60 * 1000;
const TICKS = 4;

export type BarKind = 'done' | 'running' | 'planned';

export interface GanttBar {
  key: string;
  stage: FactoryStage;
  kind: BarKind;
  label: string;
  /** Done and running bars: where it starts and how long it is, as fractions of the axis. */
  from: number;
  span: number;
  /** Planned bars: which slot after the axis. */
  slot: number;
  title: string;
}

export interface GanttRow {
  job: FactoryJobView;
  running: boolean;
  bars: GanttBar[];
}

export interface GanttTick {
  at: number;
  label: string;
}

export interface GanttModel {
  rows: GanttRow[];
  ticks: GanttTick[];
}

const time = (iso: string): number => Date.parse(iso);

/** A length of time as people say it: under 1m, 5m, 2h 10m, 3d. */
export function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60000);
  if (Number.isNaN(minutes) || minutes < 1) return 'under 1m';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 === 0 ? `${hours}h` : `${hours}h ${minutes % 60}m`;
  return hours % 24 === 0 ? `${hours / 24}d` : `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

const isOver = (job: FactoryJobView): boolean => FINAL_STAGES.includes(job.stage);

/** The spans of a job; a job saved before the spans existed starts from its creation, in the stage it is in. */
function spansOf(job: FactoryJobView): readonly StageSpan[] {
  return job.stages ?? [{ stage: job.stage, startedAt: job.createdAt }];
}

/** When a span ends: the running one of a job that is not over grows to now. */
function endOf(job: FactoryJobView, span: StageSpan, now: number): number {
  if (span.endedAt !== undefined) return time(span.endedAt);
  return isOver(job) ? time(job.endedAt ?? job.updatedAt) : now;
}

/** The stage of the pipeline the job is at, or null when it has no stages left to plan. */
function pipelineStage(job: FactoryJobView): FactoryStage | null {
  if (isOver(job) || job.stage === 'merging') return null;
  if (PIPELINE.includes(job.stage)) return job.stage;
  const back = [job.resumeStage, ...spansOf(job).map(span => span.stage).reverse()];
  return back.find((stage): stage is FactoryStage => stage !== undefined && PIPELINE.includes(stage)) ?? null;
}

/** The stages a job still has to go through to the pull request. */
export function plannedStages(job: FactoryJobView): readonly FactoryStage[] {
  const at = pipelineStage(job);
  return at === null ? [] : PIPELINE.slice(PIPELINE.indexOf(at) + 1);
}

function realBars(job: FactoryJobView, now: number, start: number, total: number): GanttBar[] {
  return spansOf(job).map((span, index) => {
    const from = time(span.startedAt);
    const to = Math.max(endOf(job, span, now), from);
    const running = span.endedAt === undefined && !isOver(job);
    return {
      key: `${index}-${span.stage}`,
      stage: span.stage,
      kind: running ? 'running' : 'done',
      label: STAGE_LABELS[span.stage],
      from: (from - start) / total,
      span: (to - from) / total,
      slot: 0,
      title: `${STAGE_LABELS[span.stage]}: ${formatDuration(to - from)}${running ? ' so far' : ''}`,
    };
  });
}

function plannedBars(job: FactoryJobView): GanttBar[] {
  return plannedStages(job).map((stage, slot) => ({
    key: `planned-${stage}`, stage, kind: 'planned', label: STAGE_LABELS[stage], from: 0, span: 0, slot, title: `${STAGE_LABELS[stage]}: still to come`,
  }));
}

/** Running jobs first, then the finished ones; the newest first in each. */
function byRecency(a: FactoryJobView, b: FactoryJobView): number {
  return Number(isOver(a)) - Number(isOver(b)) || time(b.createdAt) - time(a.createdAt) || b.seq - a.seq;
}

/** When the first job was created, or `now` when none was. */
function axisStart(jobs: readonly FactoryJobView[], now: number): number {
  return Math.min(now, ...jobs.map(job => time(job.createdAt)));
}

/** The marks of the axis: from the oldest job to now. */
function ticksOf(total: number): GanttTick[] {
  return Array.from({ length: TICKS + 1 }, (_, i) => ({
    at: i / TICKS,
    label: i === TICKS ? 'now' : `${formatDuration(total - (i / TICKS) * total)} ago`,
  }));
}

/** The rows and the axis of the Gantt view, drawn at `now`. */
export function ganttModel(jobs: readonly FactoryJobView[], now: number): GanttModel {
  const start = axisStart(jobs, now);
  const total = Math.max(now - start, MIN_AXIS_MS);
  const rows = [...jobs].sort(byRecency).map(job => ({
    job,
    running: !isOver(job),
    bars: [...realBars(job, now, start, total), ...plannedBars(job)],
  }));
  return { rows, ticks: ticksOf(total) };
}
