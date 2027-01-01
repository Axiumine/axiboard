// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The groupings of a project's sessions in the side bar: the ways it offers and the bands of "Time". The desktop's
// drawers and Axiboard Server's side bar are built on it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

type GroupMode = 'time' | 'track' | 'state' | 'next' | 'launcher';
type TimeBand = 'today' | 'yesterday' | 'week' | 'month' | 'older';

const GROUP_MODES: ReadonlyArray<readonly [GroupMode, string]> = [
  ['time', 'Time'],
  ['track', 'Track'],
  ['state', 'State'],
  ['next', 'Next step'],
  ['launcher', 'Launched by'],
];

/** The groups of "Time" in their order: what is live now, then by the time of the last event. */
const TIME_GROUPS: ReadonlyArray<readonly ['now' | TimeBand, string]> = [
  ['now', 'Now'],
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['week', 'Earlier this week'],
  ['month', 'Earlier this month'],
  ['older', 'Older'],
];

const DAY_MS = 86400000;

function startOfDay(date: number | Date): number {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** The band a time falls in: today, yesterday, this week, this month, older. */
function timeBand(time: number, now: number): TimeBand {
  const today = startOfDay(now);
  if (time >= today) return 'today';
  if (time >= today - DAY_MS) return 'yesterday';
  if (time >= today - 6 * DAY_MS) return 'week';
  if (time >= today - 29 * DAY_MS) return 'month';
  return 'older';
}

export { GROUP_MODES, TIME_GROUPS, startOfDay, timeBand };
export type { GroupMode, TimeBand };
