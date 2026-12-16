// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When the box that asks for a star on GitHub is due, under the projects list: after an hour of use; its X puts it away
// for 30 days on the clock, not of use; settled (the star is there, or it was asked for and no account can tell), it
// never comes back.

export type StarState = { usageMs: number; hiddenUntil: number; settled: boolean };

const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
const AWAY = 30 * 24 * HOUR;
/** The most one step of use may add: steps are of a minute, and a longer one is a computer that slept. */
const MAX_STEP = 2 * MINUTE;

const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

/** The state as saved, made whole. */
export function starState(saved: unknown): StarState {
  const s = (saved ?? {}) as Partial<Record<keyof StarState, unknown>>;
  return { usageMs: count(s.usageMs), hiddenUntil: count(s.hiddenUntil), settled: s.settled === true };
}

/** A month that ends more than a month ahead comes from a clock set back since: it does not hold the box away. */
export function starBoxDue({ usageMs, hiddenUntil, settled }: StarState, now: number): boolean {
  const away = hiddenUntil > now && hiddenUntil - now <= AWAY;
  return !settled && usageMs >= HOUR && !away;
}

export function addUsage(state: StarState, ms: number): StarState {
  return { ...state, usageMs: state.usageMs + Math.min(count(ms), MAX_STEP) };
}

export function putAway(state: StarState, now: number): StarState {
  return { ...state, hiddenUntil: now + AWAY };
}

export function settle(state: StarState): StarState {
  return { ...state, settled: true };
}
