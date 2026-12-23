// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The calendar of scheduled tasks as the window reads it: the data is common/schedule-calendar.ts (main draws it for a
// paired device too), and the first day of the week is the browser's.
export { startOfDay, dayKey, runsOf, buildMonth } from '../../../common/schedule-calendar';
export type { CalendarSchedule, CalendarRun, CalendarDay, Month } from '../../../common/schedule-calendar';

/** The first day of the week for a locale: 0 is Sunday, 1 Monday; Monday when the browser does not say. */
export function firstWeekday(locale: string = navigator.language): number {
  const place: Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } } = new Intl.Locale(locale);
  const info = place.getWeekInfo?.() ?? place.weekInfo;
  return info ? info.firstDay % 7 : 1;
}
