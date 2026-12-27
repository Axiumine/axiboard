// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which of a project's old data can be deleted, and from before which day: the
// rules of the main process, and what the settings and the phone offer.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { OldDataPart } from './maintenance-types';

const OLD_PARTS: readonly OldDataPart[] = ['activity', 'factory', 'plan'];

/** The last days are never deleted: they are what is worked on now. */
const NEWEST_DAYS = 7;

/** A day as YYYY-MM-DD, where the user is. */
function dayText(date: Date): string {
  return [String(date.getFullYear()), ...[date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0'))].join('-');
}

/** The day some months before `now`; the last of a shorter month. */
function dayMonthsAgo(months: number, now: Date): string {
  const last = new Date(now.getFullYear(), now.getMonth() - months + 1, 0);
  return dayText(new Date(last.getFullYear(), last.getMonth(), Math.min(now.getDate(), last.getDate())));
}

/** The newest day that can be chosen: everything before it goes. */
function newestDay(now: Date): string {
  return dayText(new Date(now.getFullYear(), now.getMonth(), now.getDate() - NEWEST_DAYS));
}

export { OLD_PARTS, dayMonthsAgo, dayText, newestDay };
