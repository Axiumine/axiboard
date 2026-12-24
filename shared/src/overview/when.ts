// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// when.ts — the times of the widgets in a few letters: how long ago, and at what time.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { formatAge } from '../factory-board-model';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** “Dec”. */
const monthOf = (date: Date): string => MONTHS[date.getMonth()] ?? '';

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
  return isToday ? time : `${monthOf(date)} ${date.getDate()}, ${time}`;
}

/** The day where the app runs, with the year when that is not this one: “23 Dec”, “23 Dec 2025”. */
function dayText(at: number, now: number): string {
  const date = new Date(at);
  const year = date.getFullYear() === new Date(now).getFullYear() ? '' : ` ${date.getFullYear()}`;
  return `${date.getDate()} ${monthOf(date)}${year}`;
}

export { agoText, clockText, dayText, monthOf };
