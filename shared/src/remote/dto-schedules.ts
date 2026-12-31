// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a device saves of a scheduled task (create-schedule, update-schedule).

import type { ScheduleCondition } from './dto';
import type { Maybe } from './maybe';

export interface ScheduleFields {
  name?: string;
  prompt?: string;
  trackId?: string | null | undefined;
  every?: '15m' | '30m' | 'hour' | 'day' | 'weekdays' | 'week' | 'once';
  atHour?: number | null | undefined;
  atMinute?: number | null | undefined;
  weekday?: number | null | undefined;
  runAt?: Maybe<string>;
  cli?: string | null | undefined;
  enabled?: boolean;
  catchUp?: boolean;
  sessionConfig?: object;
  condition?: ScheduleCondition | null;
  /** The agent it runs as; null for none. Left out, it stays as it is: a computer without create-agent-profile refuses it. */
  agentProfileId?: string | null | undefined;
}
