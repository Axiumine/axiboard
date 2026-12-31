// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The night shift: todos and plan items handed over to an agent, each started at the time chosen, a few at once, each in
// a worktree and a branch of its own, so that in the morning there are branches to review. Nothing is merged, pushed or
// opened as a pull request by Axiboard. A computer that sleeps starts nothing: what is still inside its window goes on
// when it wakes, the rest is said to be missed. It is not the software factory: there are no stages, and what the
// factory already takes is not handed over (night-choices.ts).

import type { NightItem, NightStore } from './night-store';

export interface Started {
  sessionId: string;
  branch: string;
}

export interface NightDeps {
  store: NightStore;
  /** Why this item cannot start now (the reserve, the agent's limit), or null. */
  held: (item: NightItem) => Promise<string | null>;
  start: (item: NightItem) => Promise<Started | { error: string }>;
  sessionState: (sessionId: string) => 'working' | 'waiting' | 'idle' | 'ended';
  changed: () => void;
  now: () => number;
  log: { error(...args: unknown[]): void };
}

/** A new session may look idle before its first turn. */
const SETTLE_MS = 2 * 60_000;
const WAITS_FOR_YOU = 'Waits for you in its session.';
const MISSED = 'Not started: the time ran out while the computer slept, the app was closed or the queue was full.';

/** What a running item becomes, or null while nothing changed. */
function followed(item: NightItem, { sessionState, now }: Pick<NightDeps, 'sessionState' | 'now'>): Partial<NightItem> | null {
  const state = item.sessionId ? sessionState(item.sessionId) : 'ended';
  if (state === 'ended' || (state === 'idle' && now() - (item.startedAt ?? 0) >= SETTLE_MS)) return { status: 'review', detail: '', endedAt: now() };
  const detail = state === 'waiting' ? WAITS_FOR_YOU : '';
  return detail === item.detail ? null : { detail };
}

export class NightShift {
  readonly #deps: NightDeps;
  #isBusy = false;

  constructor(deps: NightDeps) {
    this.#deps = deps;
  }

  list(): NightItem[] {
    return this.#deps.store.list();
  }

  add(items: readonly NightItem[]): void {
    this.#deps.store.add(items);
    this.#deps.changed();
  }

  /** Only what has not started can be changed or taken back. */
  change(id: string, change: Partial<Pick<NightItem, 'profileId' | 'startAt' | 'until'>>): string | null {
    const item = this.#deps.store.get(id);
    if (item?.status !== 'queued') return 'It has started already, or it is gone.';
    const next = { ...item, ...change };
    if (next.until <= next.startAt) return 'The end must be after the start.';
    this.#deps.store.change(id, { ...change, detail: '' });
    this.#deps.changed();
    return null;
  }

  cancel(id: string): string | null {
    if (this.#deps.store.get(id)?.status !== 'queued') return 'It has started already, or it is gone.';
    this.#deps.store.change(id, { status: 'cancelled', detail: '', endedAt: this.#deps.now() });
    this.#deps.changed();
    return null;
  }

  rekey(from: string, to: string): void {
    this.#deps.store.rekey(from, to);
  }

  /** One look: what ended is marked, what is due starts. A look still going is not doubled. */
  async tick(): Promise<void> {
    if (this.#isBusy) return;
    this.#isBusy = true;
    try {
      this.#follow();
      await this.#startDue();
    } finally {
      this.#isBusy = false;
    }
  }

  #follow(): void {
    for (const item of this.#deps.store.list().filter((one) => one.status === 'running')) {
      const change = followed(item, this.#deps);
      if (change) this.#note(item.id, change);
    }
  }

  async #startDue(): Promise<void> {
    const { store, now } = this.#deps;
    store.sweep(now());
    for (const item of store.list().filter((one) => one.status === 'queued' && one.startAt <= now())) {
      if (now() >= item.until) {
        this.#note(item.id, { status: 'missed', detail: item.detail || MISSED, endedAt: now() });
      } else if (store.list().filter((one) => one.batchId === item.batchId && one.status === 'running').length < item.parallel) {
        await this.#startOne(item);
      }
    }
  }

  async #startOne(item: NightItem): Promise<void> {
    const { held, start, store, now, log } = this.#deps;
    try {
      const why = await held(item);
      if (why) {
        if (why !== item.detail) this.#note(item.id, { detail: why });
        return;
      }
      // Taken back or changed while the usage was read.
      if (store.get(item.id)?.status !== 'queued') return;
      this.#note(item.id, { status: 'running', detail: 'Starting…', startedAt: now() });
      const made = await start(item);
      if ('error' in made) this.#note(item.id, { status: 'failed', detail: made.error, endedAt: now() });
      else this.#note(item.id, { sessionId: made.sessionId, branch: made.branch, detail: '' });
    } catch (err) {
      log.error(`[night] ${item.id} could not be started`, err);
      this.#note(item.id, { status: 'failed', detail: 'Axiboard could not start it (see the log).', endedAt: now() });
    }
  }

  #note(id: string, change: Partial<NightItem>): void {
    this.#deps.store.change(id, change);
    this.#deps.changed();
  }
}
