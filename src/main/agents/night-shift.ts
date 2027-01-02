// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The night shift: todos and plan items handed over to an agent, each started at the time chosen, a few at once, each in
// a worktree and a branch of its own, so that in the morning there are branches to review. Nothing is merged, pushed or
// opened as a pull request by Axiboard. A computer that sleeps starts nothing: what is still inside its window goes on
// when it wakes, the rest is said to be missed. It is not the software factory: there are no stages, and what the
// factory already takes is not handed over (night-choices.ts).

import { FARTHEST_MS } from './night-choices';
import type { NightItem, NightStore } from './night-store';
import type { UnattendedState } from './unattended-sessions';

export interface Started {
  sessionId: string;
  branch: string;
}

export interface NightDeps {
  store: NightStore;
  /** Why this item cannot start now (the reserve, the agent's limit), or null. */
  held: (item: NightItem) => Promise<string | null>;
  /** `made` is told of the worktree as soon as it is there, before the session starts in it. */
  start: (item: NightItem, made: (place: { path: string; branch: string }) => void) => Promise<Started | { error: string }>;
  /** Why what was handed over is not to be worked on any more (done, deleted, taken by the factory), or null. */
  gone: (item: NightItem) => string | null;
  /** What a session that is over left: the commits of its branch (null when not known) and whether a limit cut it. */
  outcome: (item: NightItem) => Promise<{ commits: number | null; limitReached: boolean }>;
  /** Items that failed or were missed in this look, to tell the user. */
  stopped: (items: readonly NightItem[]) => void;
  sessionState: (sessionId: string) => UnattendedState;
  changed: () => void;
  now: () => number;
  log: { error(...args: unknown[]): void };
}

/** A new session may look idle before its first turn. */
const SETTLE_MS = 2 * 60_000;
const WAITS_FOR_YOU = 'Waits for you in its session.';
const MISSED = 'Not started: the time ran out while the computer slept, the app was closed or the queue was full.';

const STARTING = 'Starting…';
const CUT_SHORT = 'Axiboard was closed while it started.';
const LIMIT = 'The usage limit was reached: the work may be partial.';
const NO_COMMIT = 'It stopped with no commit on its branch: open its session.';

/** What an item whose session is over becomes: a branch to review only when there is something on it. */
async function over(item: NightItem, { outcome, now }: Pick<NightDeps, 'outcome' | 'now'>): Promise<Partial<NightItem>> {
  const { commits, limitReached } = await outcome(item);
  const noted = commits === 0 ? NO_COMMIT : '';
  return { status: commits === 0 ? 'failed' : 'review', detail: limitReached ? LIMIT : noted, endedAt: now() };
}

/** What a running item becomes, or null while nothing changed. */
async function followed(item: NightItem, deps: Pick<NightDeps, 'sessionState' | 'outcome' | 'now'>): Promise<Partial<NightItem> | null> {
  const { sessionState, now } = deps;
  // Looks never overlap: running with no session is a start that never ended.
  // What follows STARTING names the worktree that was made, when one was.
  if (!item.sessionId) return { status: 'failed', detail: CUT_SHORT + item.detail.slice(STARTING.length), endedAt: now() };
  const state = sessionState(item.sessionId);
  if (state === 'ended' || (state === 'idle' && now() - (item.startedAt ?? 0) >= SETTLE_MS)) return over(item, deps);
  const detail = state === 'waiting' ? WAITS_FOR_YOU : '';
  return detail === item.detail ? null : { detail };
}

export class NightShift {
  readonly #deps: NightDeps;
  #isBusy = false;
  /** What failed or was missed in the look that goes on. */
  readonly #stopped: string[] = [];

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
    const latest = this.#deps.now() + FARTHEST_MS;
    if ([change.startAt, change.until].some((time) => time !== undefined && time > latest)) return 'Choose a time within 8 days.';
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
      await this.#follow();
      await this.#startDue();
      this.#tellStopped();
    } finally {
      this.#isBusy = false;
    }
  }

  #tellStopped(): void {
    const items = this.#stopped.splice(0).flatMap((id) => this.#deps.store.get(id) ?? []);
    if (items.length) this.#deps.stopped(items);
  }

  async #follow(): Promise<void> {
    for (const { id } of this.#deps.store.list().filter((one) => one.status === 'running')) {
      // Read again: while an earlier one was looked at, its session may have changed id, or its project gone.
      const item = this.#deps.store.get(id);
      if (!item) continue;
      const change = await followed(item, this.#deps);
      if (change) this.#note(item.id, change);
    }
  }

  async #startDue(): Promise<void> {
    const { store, now } = this.#deps;
    store.sweep(now());
    for (const { id } of store.list().filter((one) => one.status === 'queued' && one.startAt <= now())) {
      // Read again: while an earlier one was started, this one may have been changed or taken back.
      const item = store.get(id);
      if (item?.status !== 'queued' || item.startAt > now()) continue;
      if (now() >= item.until) {
        this.#note(item.id, { status: 'missed', detail: item.detail || MISSED, endedAt: now() });
      } else if (store.list().filter((one) => one.batchId === item.batchId && one.status === 'running').length < item.parallel) {
        await this.#startOne(item);
      }
    }
  }

  /** The item as it is now, when it is still to start as it was judged: it may have been changed or taken back. */
  #stillDue(judged: NightItem): NightItem | null {
    const { store, now } = this.#deps;
    const item = store.get(judged.id);
    const isSame = item?.status === 'queued' && item.profileId === judged.profileId;
    return isSame && item.startAt <= now() && now() < item.until ? item : null;
  }

  async #startOne(queued: NightItem): Promise<void> {
    const { held, gone, now, log } = this.#deps;
    try {
      const why = await held(queued);
      const item = this.#stillDue(queued);
      if (!item) return;
      const dropped = gone(item);
      if (dropped) this.#note(item.id, { status: 'cancelled', detail: dropped, endedAt: now() });
      else if (!why) await this.#start(item);
      else if (why !== item.detail) this.#note(item.id, { detail: why });
    } catch (err) {
      log.error(`[night] ${queued.id} could not be started`, err);
      this.#note(queued.id, { status: 'failed', detail: 'Axiboard could not start it (see the log).', branch: null, endedAt: now() });
    }
  }

  async #start(item: NightItem): Promise<void> {
    const { start, now } = this.#deps;
    this.#note(item.id, { status: 'running', detail: STARTING, startedAt: now() });
    const made = await start(item, ({ path, branch }) => this.#note(item.id, { branch, detail: `${STARTING} Its worktree is ${path}.` }));
    // Of a start that failed, the error names what is left.
    if ('error' in made) this.#note(item.id, { status: 'failed', detail: made.error, branch: null, endedAt: now() });
    else this.#note(item.id, { sessionId: made.sessionId, branch: made.branch, detail: '' });
  }

  #note(id: string, change: Partial<NightItem>): void {
    if (change.status === 'failed' || change.status === 'missed') this.#stopped.push(id);
    this.#deps.store.change(id, change);
    this.#deps.changed();
  }
}
