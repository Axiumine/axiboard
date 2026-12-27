// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { stageLabelOf } from '@axiboard/shared/factory-board-model';
import { ganttModel, type BarKind } from '@axiboard/shared/factory-gantt-model';
import type { FactoryJobDto } from '@axiboard/shared/remote/dto-factory';

// The Timeline of the Factory tab: the desktop's Gantt view (@axiboard/shared/factory-gantt-model) as bars a screen can place. A row
// is a job; its track holds the stages it went through as bars as long as they really took, the running one growing to now, and
// then the stages it still has to go through in equal slots. A real bar is placed as a share of the real part of the track, a planned
// one by its slot. Pure: components/factory/FactoryTimeline.tsx draws it.

export type TimelineBar = {
  key: string;
  kind: BarKind;
  /** The stage's name when the bar is wide enough to hold it. */
  text: string | null;
  /** The bar's name and how long it took, for a screen reader. */
  title: string;
  /** Real bars: where it starts and how long it is, as shares of the real part of the track (0 to 1). */
  from: number;
  span: number;
  /** Planned bars: which slot after the real part. */
  slot: number;
};

export type TimelineRow = { id: string; title: string; stage: string; running: boolean; bars: TimelineBar[] };

export type Timeline = {
  rows: TimelineRow[];
  /** The marks of the axis ("2h ago … now") and where each is, as a share of the real part. */
  ticks: { at: number; label: string }[];
  /** The slots the planned stages of the row with the most left need. */
  slots: number;
};

/** How wide a slot of a stage still to come is at most, in dp. */
export const SLOT = 56;
/** The slots' worth of room the stages that were run keep, however many stages are still to come. */
export const REAL_SLOTS = 3;
const SLOT_FLOOR = 8;

/**
 * The width of a slot in a track `width` dp wide with `slots` of them: the full slot where there is room, else what leaves the real
 * part of the track three slots' worth, so the bars of the stages that were run are always there to be seen.
 */
export function slotWidth(width: number, slots: number): number {
  return Math.max(SLOT_FLOOR, Math.min(SLOT, Math.floor(width / (slots + REAL_SLOTS))));
}

/** What a screen reader says of a row: the job and its stage, then each bar with what it is (how long it took, or still to come). */
export const rowLabel = (row: TimelineRow): string => [row.title, row.stage, ...row.bars.map((bar) => bar.title)].join('. ');

/** A share of the track as the number a style takes, to five places. */
export const share = (value: number): number => Number(value.toFixed(5));

export function timelineOf(jobs: readonly FactoryJobDto[], now: number): Timeline {
  const { rows, ticks, slots } = ganttModel(jobs, now);
  return {
    ticks,
    slots,
    rows: rows.map(({ job, running, bars }) => ({
      id: job.id,
      title: job.title,
      stage: stageLabelOf(job),
      running,
      bars: bars.map((bar) => ({
        key: bar.key,
        kind: bar.kind,
        text: bar.labelled ? bar.label : null,
        title: bar.title,
        from: share(bar.from),
        span: share(bar.span),
        slot: bar.slot,
      })),
    })),
  };
}
