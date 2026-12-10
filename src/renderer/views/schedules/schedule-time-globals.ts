// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The schedule-time functions (common/schedule-time.ts, a UMD module main
// requires too), imported: the dialog and the model's typed view of them.
import * as ScheduleTimeModule from '../../../common/schedule-time';

/** A schedule row's timing fields. */
export interface ScheduleTiming {
  every?: string;
  atHour?: number | null;
  atMinute?: number | null;
  weekday?: number | null;
  cron?: string | null;
}

export interface SchedulePreset {
  every: string;
  label: string;
}

interface ScheduleTimeGlobals {
  PRESETS?: SchedulePreset[];
  WEEKDAYS?: string[];
  nextDueAt?: (schedule: ScheduleTiming | null | undefined, fromMs: number) => number | null;
  describeNextRun?: (dueMs: number, nowMs: number) => string;
  describeTiming?: (schedule: ScheduleTiming | null | undefined) => string;
}

/** The module's API object (module.exports, the default export of the CommonJS module). */
function scheduleTime(): Required<ScheduleTimeGlobals> {
  const module = ScheduleTimeModule as unknown as { default?: unknown };
  return (module.default ?? module) as Required<ScheduleTimeGlobals>;
}

function global<K extends keyof ScheduleTimeGlobals>(name: K): NonNullable<ScheduleTimeGlobals[K]> {
  return scheduleTime()[name] as NonNullable<ScheduleTimeGlobals[K]>;
}

export const nextDueAt = (schedule: ScheduleTiming | null | undefined, fromMs: number): number | null => global('nextDueAt')(schedule, fromMs);
export const describeNextRun = (dueMs: number, nowMs: number): string => global('describeNextRun')(dueMs, nowMs);
export const describeTiming = (schedule: ScheduleTiming | null | undefined): string => global('describeTiming')(schedule);
/** The presets of the dialog (every, label). */
export const presets = (): SchedulePreset[] => global('PRESETS');
export const weekdays = (): string[] => global('WEEKDAYS');
