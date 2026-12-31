// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/** The ids of the rows of "While you are away": what the search knows them by and what AwaySettings marks. */
export const AWAY_IDS = {
  byDay: 'away-by-day',
  atNight: 'away-at-night',
  nightHours: 'away-night-hours',
  unread: 'away-unread',
  morning: 'away-morning',
  queue: 'away-queue',
} as const;
