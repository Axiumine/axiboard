// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Gantt view in text: a row for each job, the stages it went through as long as they took, then the ones still to come.
import { stageLabelOf } from '@axiboard/shared/factory-board-model';
import { ganttModel, type GanttBar } from '@axiboard/shared/factory-gantt-model';
import type { FactoryJobDto } from '@axiboard/shared/remote/dto-factory';
import { plainText } from '../../ui/plain-text';

const MARKS = { done: '█', running: '▓', planned: '░' } as const;

export interface TimelineRow {
  readonly id: string;
  readonly title: string;
  readonly stage: string;
  /** The job's track, as wide as asked. */
  readonly track: string;
  /** Each bar in words: what it is and how long it took, or that it is still to come. */
  readonly words: string;
}

export interface Timeline {
  readonly rows: readonly TimelineRow[];
  /** The labels of the axis, each where it is in the track. */
  readonly axis: string;
}

interface Widths {
  readonly real: number;
  readonly slot: number;
  readonly width: number;
}

/** A slot for each stage to come; what was really run keeps at least the room of three. */
function widthsOf(width: number, slots: number): Widths {
  const slot = Math.max(1, Math.min(4, Math.floor(width / (slots + 3))));
  return { slot, real: Math.max(1, width - slot * slots), width };
}

function trackOf(bars: readonly GanttBar[], { real, slot, width }: Widths): string {
  const cells = Array.from({ length: width }, () => ' ');
  for (const bar of bars) {
    const planned = bar.kind === 'planned';
    const from = planned ? real + bar.slot * slot : Math.min(real - 1, Math.round(bar.from * real));
    const size = planned ? slot : Math.max(1, Math.round(bar.span * real));
    // Two bars side by side are told apart by the blank that ends each.
    for (let at = from; at < Math.min(width, from + size); at += 1) cells[at] = at === from + size - 1 && size > 1 ? '▏' : MARKS[bar.kind];
  }
  return cells.join('');
}

function axisOf(ticks: readonly { at: number; label: string }[], { real, width }: Widths): string {
  const cells = Array.from({ length: width }, () => ' ');
  let free = 0;
  for (const { at, label } of ticks) {
    const from = Math.max(0, Math.min(width - label.length, Math.round(at * real) - Math.floor(label.length / 2)));
    if (from < free) continue;
    for (let at = 0; at < label.length; at += 1) cells[from + at] = label.charAt(at);
    free = from + label.length + 1;
  }
  return cells.join('').slice(0, width);
}

export function timelineOf(jobs: readonly FactoryJobDto[], now: number, width: number): Timeline {
  const { rows, ticks, slots } = ganttModel(jobs, now);
  const widths = widthsOf(Math.max(10, width), slots);
  return {
    axis: axisOf(ticks, widths),
    rows: rows.map(({ job, bars }) => ({
      id: job.id,
      title: plainText(job.title),
      stage: stageLabelOf(job),
      track: trackOf(bars, widths),
      words: bars.map((bar) => bar.title).join('. '),
    })),
  };
}
