// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// donate.js — the donation box: the amounts it offers, the PayPal page each
// one opens, and when the box shows at the foot of the projects list.
//
// The box in Settings is always there. The one under the projects list shows
// after an hour of use; its X puts it away for a month (30 days on the clock,
// not of use), and once the user has donated (pressed Donate, here or in
// Settings) it never comes back. Each app keeps the state below and counts its
// own time of use.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { textOf } from './text-of';

type DonateState = { usageMs: number; showAtMs: number; hiddenUntil: number; donated: boolean };

const DONATE_AMOUNTS: readonly string[] = ['0.99', '1.49', '1.99', '4.99', '9.99'];
const DONATE_DEFAULT_AMOUNT = '1.49';
const DONATE_CURRENCY = 'EUR';
const PAYPAL_ME = 'https://www.paypal.com/paypalme/vinf/';

/** The time of use before the box under the projects list shows the first time. */
const DONATE_EVERY_MS = 60 * 60 * 1000;
/** How long the X keeps the box away: a month, on the clock. */
const DONATE_REAPPEAR_MS = 30 * 24 * 60 * 60 * 1000;
/**
 * The most one step of use may add. The apps count in steps of a minute; a
 * longer one is a computer that slept or an app frozen in the background,
 * not use.
 */
const DONATE_MAX_STEP_MS = 2 * 60 * 1000;

/** The PayPal page for an amount; anything not offered falls back to the default one. */
function donateUrl(amount: string): string {
  const asked = textOf(amount);
  const offered = DONATE_AMOUNTS.includes(asked) ? asked : DONATE_DEFAULT_AMOUNT;
  return PAYPAL_ME + offered + DONATE_CURRENCY;
}

/** How the combo shows an amount: "€1.49". */
function donateLabel(amount: string): string {
  return '€' + amount;
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object';
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

/**
 * The state as saved, made whole: the time of use so far, the time of use
 * at which the box first shows (an hour in), when the X's month ends (a
 * time of day in ms, 0 when the X was never pressed) and whether the user
 * donated.
 */
function donateState(saved: unknown): DonateState {
  const s = isRecord(saved) ? saved : {};
  return {
    usageMs: count(s.usageMs),
    showAtMs: count(s.showAtMs) || DONATE_EVERY_MS,
    hiddenUntil: count(s.hiddenUntil),
    donated: s.donated === true,
  };
}

/**
 * Whether the box under the projects list shows at `now`. A month that ends
 * more than a month ahead comes from a clock that was set back since: it
 * does not hold the box away.
 */
function donateBoxDue(state: unknown, now: number = Date.now()): boolean {
  const s = donateState(state);
  const away = s.hiddenUntil > now && s.hiddenUntil - now <= DONATE_REAPPEAR_MS;
  return !s.donated && s.usageMs >= s.showAtMs && !away;
}

/** `ms` more of use, at most one step's worth. */
function addDonateUsage(state: unknown, ms: number): DonateState {
  const s = donateState(state);
  return { ...s, usageMs: s.usageMs + Math.min(count(ms), DONATE_MAX_STEP_MS) };
}

/** The X: the box goes for a month, from `now`. */
function closeDonateBox(state: unknown, now: number = Date.now()): DonateState {
  return { ...donateState(state), hiddenUntil: now + DONATE_REAPPEAR_MS };
}

/** Donate was pressed: the box under the projects list does not come back. */
function markDonated(state: unknown): DonateState {
  return { ...donateState(state), donated: true };
}

export type { DonateState };

export { DONATE_AMOUNTS, DONATE_DEFAULT_AMOUNT, DONATE_CURRENCY, DONATE_EVERY_MS, DONATE_REAPPEAR_MS, DONATE_MAX_STEP_MS, donateUrl, donateLabel, donateState, donateBoxDue, addDonateUsage, closeDonateBox, markDonated };
