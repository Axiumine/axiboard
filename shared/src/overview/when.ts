// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// when.ts — the times of the widgets in a few letters: how long ago, at what time, and when next.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { formatAge } from '../factory-board-model';

const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The first day of a week, “Dec” and 22. */
interface FirstDay {
  day: number;
  month: string;
}

/** Empty for a day or a month of a date nobody can read. */
const nameIn = (names: readonly string[], index: number): string => names[index] ?? '';

/** “Dec”. */
const monthOf = (date: Date): string => nameIn(MONTHS, date.getMonth());

/** A time as the sources give it: in milliseconds, or as a text. */
type Time = number | string | null | undefined;

/** NaN for a time nobody can read. */
const msOf = (at: Time): number => (at === null || at === undefined ? NaN : new Date(at).getTime());

/** How long ago: “just now”, “5m”, “2h”, “3d”; empty for a time nobody can read. */
function agoText(at: Time, now: number): string {
  const ms = msOf(at);
  return Number.isFinite(ms) ? formatAge(new Date(ms).toISOString(), now) : '';
}

const timeOf = (date: Date): string => [date.getHours(), date.getMinutes()].map((part) => String(part).padStart(2, '0')).join(':');
const dayOf = (date: Date): string => `${monthOf(date)} ${date.getDate()}`;

/** The day of the calendar a time is in, as a number: a day of 23 or 25 hours counts as one. */
function dayNumber(ms: number): number {
  const date = new Date(ms);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
}
const daysBetween = (from: number, to: number): number => dayNumber(to) - dayNumber(from);

/** The time of day where the app runs, with the day when that is not today: “14:05”, “Dec 22, 14:05”. */
function clockText(at: number, now: number): string {
  const date = new Date(at);
  return daysBetween(at, now) === 0 ? timeOf(date) : `${dayOf(date)}, ${timeOf(date)}`;
}

/** When something that is to come is: “19:00”, “tomorrow 08:30”, “Fri 08:30” within a week, else “Dec 28, 08:30”. */
function dueText(at: number, now: number): string {
  const date = new Date(at);
  const days = daysBetween(now, at);
  if (days === 1) return `tomorrow ${timeOf(date)}`;
  return days > 1 && days < 7 ? `${nameIn(WEEKDAYS, date.getDay())} ${timeOf(date)}` : clockText(at, now);
}

/** The same where there is little room and the hour of a day further on matters less: “19:00” within 24 hours, “Fri” within a week, else “Dec 28”. */
function resetText(at: number, now: number): string {
  const date = new Date(at);
  if (at - now < DAY_MS) return timeOf(date);
  return daysBetween(now, at) < 7 ? nameIn(WEEKDAYS, date.getDay()) : dayOf(date);
}

const HALF_A_DAY_MS = 12 * 3_600_000;

/** When something was, after a verb: “just now”, “5m ago”, “yesterday”; empty for a time nobody can read. */
function pastText(at: Time, now: number): string {
  const ago = agoText(at, now);
  const ms = msOf(at);
  if (daysBetween(ms, now) === 1 && now - ms >= HALF_A_DAY_MS) return 'yesterday';
  return ago && ago !== 'just now' ? `${ago} ago` : ago;
}

/** A day named “2026-12-23”, wherever the app runs: “Wed, Dec 23”. */
function dayText(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  return `${nameIn(WEEKDAYS, date.getUTCDay())}, ${nameIn(MONTHS, date.getUTCMonth())} ${date.getUTCDate()}`;
}

/** The day where the app runs, with the year when that is not this one: “Dec 23”, “Dec 23, 2025”. */
function dateText(at: number, now: number): string {
  const date = new Date(at);
  const year = date.getFullYear() === new Date(now).getFullYear() ? '' : `, ${date.getFullYear()}`;
  return `${dayOf(date)}${year}`;
}

/** The name of a week under its column, by its first day: “Nov 17”, “24”, “Dec 1”: the month where it changes. Two in a row would not fit: the first week leaves it to the next. */
function weekLabel({ day, month }: FirstDay, before: FirstDay | undefined, next: FirstDay | undefined): string {
  const isSaid = before ? before.month === month : next !== undefined && next.month !== month;
  return isSaid ? String(day) : `${month} ${day}`;
}

export type { FirstDay };
export { agoText, clockText, dateText, dayText, dueText, monthOf, pastText, resetText, weekLabel };
