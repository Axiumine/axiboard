// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { QueryClient } from '@tanstack/react-query';

/** The scheduled tasks and their calendar, after a write: what was read stays fresh until told otherwise (remote/query). */
export function refreshSchedules(client: QueryClient): Promise<unknown> {
  return Promise.all([client.invalidateQueries({ queryKey: ['schedules'] }), client.invalidateQueries({ queryKey: ['schedule-calendar'] })]);
}
