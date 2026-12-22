// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The schedule-time functions (common/schedule-time.ts, a UMD module main
// requires too, and common/schedule-timing.ts, which adds the one-shot),
// imported: the dialog and the model's typed view of them.
import { narrowed } from '../../../common/narrow';
import * as ScheduleTimeModule from '../../../common/schedule-time';
import * as Timing from '../../../common/schedule-timing';
import { isList, isRecord } from '../../../common/unknown-values';

/** A schedule row's timing fields. */
export interface ScheduleTiming {
  every?: string;
  atHour?: number | null;
  atMinute?: number | null;
  weekday?: number | null;
  cron?: string | null;
  /** A one-shot's instant (ISO text), and, for it to know it ran, the last run. */
  runAt?: string | null;
  lastRunAt?: string | null;
}

export interface SchedulePreset {
  every: string;
  label: string;
}

/** What of schedule-time is read here, which declares no export of its own. */
interface ScheduleTimeApi {
  WEEKDAYS: string[];
  describeNextRun: (dueMs: number, nowMs: number) => string;
}

const isScheduleTime = (value: unknown): value is ScheduleTimeApi =>
  isRecord(value) && isList(value.WEEKDAYS) && typeof value.describeNextRun === 'function';

/** The module's API object (module.exports, the default export of the CommonJS module). */
function scheduleTime(): ScheduleTimeApi {
  const module: { default?: unknown } = ScheduleTimeModule;
  return narrowed(module.default ?? module, isScheduleTime, 'the schedule time functions');
}

export const nextDueAt = (schedule: ScheduleTiming | null | undefined, fromMs: number): number | null => Timing.nextDueAt(schedule, fromMs);
export const describeNextRun = (dueMs: number, nowMs: number): string => scheduleTime().describeNextRun(dueMs, nowMs);
export const describeTiming = (schedule: ScheduleTiming | null | undefined): string => Timing.describeTiming(schedule);
/** The presets of the dialog (every, label): the repeating ones and the one-shot. */
export const presets = (): SchedulePreset[] => Timing.PRESETS;
export const weekdays = (): string[] => scheduleTime().WEEKDAYS;
