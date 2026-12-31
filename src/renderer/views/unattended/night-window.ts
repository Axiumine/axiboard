// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The window of a night from two clock times: the one that is running now, else the next.

const at = (now: Date, days: number, time: string): number => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, Number(time.slice(0, 2)), Number(time.slice(3, 5))).getTime();

/** Times as "HH:MM"; an end that is not after the start is the next day's. */
export function nightWindow(from: string, to: string, now: Date): { startAt: number; until: number } {
  const overnight = to <= from ? 1 : 0;
  // The first night that is not over: the one begun yesterday, today's, else tomorrow's.
  const day = [-1, 0].find((one) => at(now, one + overnight, to) > now.getTime()) ?? 1;
  return { startAt: at(now, day, from), until: at(now, day + overnight, to) };
}

export const whenText = (time: number): string => new Date(time).toLocaleString('en-US', { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
