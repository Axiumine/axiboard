// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A made-up scheduled task.
import type { Schedule } from '@axiboard/shared/remote/dto';

export const SCHEDULE: Schedule = {
  id: 's1',
  name: 'Morning triage',
  prompt: 'Look around',
  projectId: 'p1',
  trackId: null,
  cwd: null,
  every: 'day',
  atHour: 9,
  atMinute: 30,
  weekday: null,
  cron: null,
  cli: null,
  enabled: true,
  lastRunAt: null,
};
