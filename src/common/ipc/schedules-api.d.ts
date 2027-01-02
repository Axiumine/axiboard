// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.api of the scheduled tasks. types.d.ts puts it in WindowApi.
import type { ScheduleCheckAnswer, ScheduleContext, ScheduleLaunch } from './p3-answers';

export interface SchedulesApi {
  listSchedules(): Promise<unknown>;
  createSchedule(spec?: unknown): Promise<{ error?: string; schedule?: { id: string } } | null | undefined>;
  updateSchedule(id?: unknown, patch?: unknown): Promise<{ error?: string } | null | undefined>;
  /** The user's yes to a start in Bypass by itself, for the condition they were shown. Only a page of the app may give it. */
  allowScheduleBypass(id: string, condition: unknown, allowed: boolean): Promise<{ error?: string } | null | undefined>;
  deleteSchedule(id?: unknown): Promise<{ error?: string } | null | undefined>;
  resolveScheduleLaunch(id?: unknown): Promise<ScheduleLaunch | null | undefined>;
  getScheduleContext(spec?: unknown): Promise<ScheduleContext>;
  testScheduleCheck(spec?: unknown): Promise<ScheduleCheckAnswer>;
  onScheduleDue(callback: (launch: ScheduleLaunch) => void): () => void;
}
