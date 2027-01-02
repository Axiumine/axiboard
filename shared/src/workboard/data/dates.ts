// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// dates.ts — the days and times of a table: texts that sort as they are, of no zone, so that a day is the same day
// wherever it is read.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { DateValue } from './model';

/** A moment in the form it is kept: the day, and the time after a T when it has one. */
const DAY = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (value: number | string): string => String(value).padStart(2, '0');
const digits = (text: string | undefined, least: number, most = least): text is string => text !== undefined && text.length >= least && text.length <= most && /^\d+$/.test(text);

/** 2027-01-14, or 14/01/2027 with the day first. */
function dayOf(text: string): string | null {
  const isIso = text.includes('-');
  const parts = isIso ? text.split('-') : text.split(/[/.]/);
  const [year, month, day] = isIso ? parts : parts.toReversed();
  if (parts.length !== 3 || !digits(year, 4) || !digits(month, 1, 2) || !digits(day, 1, 2)) return null;
  const made = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return made.getUTCMonth() === Number(month) - 1 && made.getUTCDate() === Number(day) ? `${year}-${pad(month)}-${pad(day)}` : null;
}

/** 9:30, with the seconds and the zone of another program left out. */
function timeOf(text: string): string | null {
  const [hour, minute] = text.split(':');
  const minutes = minute?.slice(0, 2);
  if (!digits(hour, 1, 2) || !digits(minutes, 2) || Number(hour) > 23 || Number(minutes) > 59) return null;
  return `${pad(hour)}:${minutes}`;
}

/** A moment as somebody types it, in the form it is kept; null when it is none. */
function momentOf(text: string): string | null {
  const [first = '', second, ...rest] = text.trim().split(/[T ,]+/);
  const day = dayOf(first);
  if (day === null || rest.length > 0) return null;
  if (second === undefined) return day;
  const time = timeOf(second);
  return time === null ? null : `${day}T${time}`;
}

/** Whether the text is a moment in the form it is kept. */
const isMoment = (text: unknown): text is string => typeof text === 'string' && momentOf(text) === text;

/** 14 Jan, with the year when it is not `year`, and the time when there is one. */
function shortMoment(text: string, year: number): string {
  const found = DAY.exec(text);
  if (!found) return text;
  const [, y, month, day, hour, minute] = found;
  const other = Number(y) === year ? '' : ` ${y}`;
  const date = `${Number(day)} ${MONTHS[Number(month) - 1] ?? ''}${other}`;
  return hour === undefined ? date : `${date} ${hour}:${minute}`;
}

const shortDate = ({ start, end }: DateValue, year: number): string => (end === undefined ? shortMoment(start, year) : `${shortMoment(start, year)} → ${shortMoment(end, year)}`);

export { isMoment, momentOf, shortDate, shortMoment };
