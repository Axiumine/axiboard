// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// when.ts — the times of the widgets in a few letters: how long ago, and at what time.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { formatAge } from '../factory-board-model';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** How long ago: “just now”, “5m”, “2h”, “3d”; empty for a time nobody can read. */
function agoText(at: number | string | null | undefined, now: number): string {
  const ms = at === null || at === undefined ? NaN : new Date(at).getTime();
  return Number.isFinite(ms) ? formatAge(new Date(ms).toISOString(), now) : '';
}

/** The time of day where the app runs, with the day when that is not today: “14:05”, “Dec 22, 14:05”. */
function clockText(at: number, now: number): string {
  const date = new Date(at);
  const time = [date.getHours(), date.getMinutes()].map(part => String(part).padStart(2, '0')).join(':');
  const isToday = date.toDateString() === new Date(now).toDateString();
  return isToday ? time : `${MONTHS[date.getMonth()] ?? ''} ${date.getDate()}, ${time}`;
}

/** A day named “2026-12-23”, wherever the app runs: “Wed, Dec 23”. */
function dayText(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  return `${WEEKDAYS[date.getUTCDay()] ?? ''}, ${MONTHS[date.getUTCMonth()] ?? ''} ${date.getUTCDate()}`;
}

export { agoText, clockText, dayText };
