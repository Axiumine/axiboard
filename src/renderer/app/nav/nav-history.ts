// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// nav-history.ts — the screens the main area showed, newest last, for the
// mouse's back button (nav-back.ts draws them again).
//
// Each entry is { key, ... }: `key` names the screen (the same screen has the
// same key), the rest is whatever nav-back.ts needs to bring it back. The last
// entry is the screen on show. `depth` is how many screens the back button can
// go back, so at most depth + 1 entries are kept; 0 turns the history off.
//
// No DOM, no Node: a pure model.

import { present } from '../../../common/present';

export const DEFAULT_DEPTH = 20;
export const MAX_DEPTH = 200;

/** A screen of the main area: `key` names it, the rest is what brings it back. */
export interface NavEntry {
  key: string;
  [field: string]: unknown;
}

export interface NavHistory<E extends NavEntry = NavEntry> {
  readonly depth: number;
  readonly size: number;
  readonly going: boolean;
  setDepth(value: unknown): void;
  record(entry: E | null | undefined): boolean;
  settle(entry: E | null | undefined): void;
  canBack(): boolean;
  back(restore: (entry: E) => unknown): Promise<E | null>;
  clear(): void;
  snapshot(): E[];
}

/** A depth from a setting: a whole number from 0 to MAX_DEPTH, else `fallback`. */
export function normalizeDepth(value: unknown, fallback: number = DEFAULT_DEPTH): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(MAX_DEPTH, Math.max(0, Math.floor(value)));
}

/** What a history keeps: how many screens it goes back, its entries (newest last), and whether it is going back now. */
interface Screens<E> {
  limit: number;
  entries: E[];
  going: boolean;
}

function trim(screens: Screens<unknown>): void {
  if (screens.entries.length > screens.limit + 1) screens.entries = screens.entries.slice(screens.entries.length - (screens.limit + 1));
}

const canGoBack = (screens: Screens<unknown>): boolean => screens.limit > 0 && screens.entries.length > 1;

/**
 * The screen now on show. The same screen as the last one only refreshes
 * it. Nothing is recorded while `back` brings a screen back, or when the
 * history is off. Returns true when the entry was added.
 */
function recordScreen<E extends NavEntry>(screens: Screens<E>, entry: E | null | undefined): boolean {
  if (!entry || typeof entry.key !== 'string' || screens.limit === 0 || screens.going) return false;
  const { entries } = screens;
  const top = entries[entries.length - 1];
  if (top && top.key === entry.key) {
    entries[entries.length - 1] = entry;
    return false;
  }
  entries.push(entry);
  trim(screens);
  return true;
}

/**
 * One screen back. `restore(entry)` brings the screen back and answers
 * whether it could (a project or session that is gone cannot). A screen
 * that cannot come back is skipped for the one before it. Resolves with
 * the entry on show, or null when there is nowhere to go.
 */
async function backOneScreen<E>(screens: Screens<E>, restore: (entry: E) => unknown): Promise<E | null> {
  if (screens.going || !canGoBack(screens)) return null;
  screens.going = true;
  try {
    while (screens.entries.length > 1) {
      screens.entries.pop();
      const target = present(screens.entries.at(-1), 'the screen before the one on show');
      let done = false;
      try {
        done = (await restore(target)) !== false;
      } catch {
        done = false;
      }
      if (done) return target;
    }
    return null;
  } finally {
    screens.going = false;
  }
}

export function createNavHistory<E extends NavEntry = NavEntry>({ depth = DEFAULT_DEPTH }: { depth?: unknown } = {}): NavHistory<E> {
  const screens: Screens<E> = { limit: normalizeDepth(depth), entries: [], going: false };

  return {
    get depth() {
      return screens.limit;
    },
    get size() {
      return screens.entries.length;
    },
    get going() {
      return screens.going;
    },

    setDepth(value) {
      screens.limit = normalizeDepth(value, screens.limit);
      if (screens.limit === 0) screens.entries = [];
      else trim(screens);
    },

    record: (entry) => recordScreen(screens, entry),

    /** After a screen was brought back: what is really on show now takes the place of its entry. */
    settle(entry) {
      if (!entry || typeof entry.key !== 'string' || screens.limit === 0 || !screens.entries.length) return;
      screens.entries[screens.entries.length - 1] = entry;
    },

    canBack: () => canGoBack(screens),
    back: (restore) => backOneScreen(screens, restore),

    clear() {
      screens.entries = [];
    },
    snapshot() {
      return screens.entries.slice();
    },
  };
}
