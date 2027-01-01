// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The day a week starts on in a locale, for the calendar of the scheduled tasks: 0 is Sunday, 1 Monday; Monday when the
// system does not say. The window gives its browser's locale, the terminal its computer's.

type Weeks = Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };

function firstWeekdayOf(locale: string): number {
  const place: Weeks = new Intl.Locale(locale);
  const info = place.getWeekInfo?.() ?? place.weekInfo;
  return info ? info.firstDay % 7 : 1;
}

export { firstWeekdayOf };
