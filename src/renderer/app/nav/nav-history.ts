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

export function createNavHistory<E extends NavEntry = NavEntry>({ depth = DEFAULT_DEPTH }: { depth?: unknown } = {}): NavHistory<E> {
  let limit = normalizeDepth(depth);
  let entries: E[] = [];
  let going = false;

  function trim(): void {
    if (entries.length > limit + 1) entries = entries.slice(entries.length - (limit + 1));
  }

  const history: NavHistory<E> = {
    get depth() { return limit; },
    get size() { return entries.length; },
    get going() { return going; },

    setDepth(value) {
      limit = normalizeDepth(value, limit);
      if (limit === 0) entries = [];
      else trim();
    },

    /**
     * The screen now on show. The same screen as the last one only refreshes
     * it. Nothing is recorded while `back` brings a screen back, or when the
     * history is off. Returns true when the entry was added.
     */
    record(entry) {
      if (!entry || typeof entry.key !== 'string' || limit === 0 || going) return false;
      const top = entries[entries.length - 1];
      if (top && top.key === entry.key) {
        entries[entries.length - 1] = entry;
        return false;
      }
      entries.push(entry);
      trim();
      return true;
    },

    /** After a screen was brought back: what is really on show now takes the place of its entry. */
    settle(entry) {
      if (!entry || typeof entry.key !== 'string' || limit === 0 || !entries.length) return;
      entries[entries.length - 1] = entry;
    },

    canBack() { return limit > 0 && entries.length > 1; },

    /**
     * One screen back. `restore(entry)` brings the screen back and answers
     * whether it could (a project or session that is gone cannot). A screen
     * that cannot come back is skipped for the one before it. Resolves with
     * the entry on show, or null when there is nowhere to go.
     */
    async back(restore) {
      if (going || !history.canBack()) return null;
      going = true;
      try {
        while (entries.length > 1) {
          entries.pop();
          const target = entries[entries.length - 1];
          let done = false;
          try { done = (await restore(target)) !== false; } catch { done = false; }
          if (done) return target;
        }
        return null;
      } finally {
        going = false;
      }
    },

    clear() { entries = []; },
    snapshot() { return entries.slice(); },
  };
  return history;
}
