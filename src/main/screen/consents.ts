// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user let each session look at: an app, or all that is on the screen,
// for some minutes. It is kept in memory alone, and ends with the session, with
// the lock of the screen and with the app. The time is that of a clock nobody
// can set back.

export const CONSENT_MINUTES = 10;
/** Where nobody would know that the screen is locked (lock.ts). */
export const SHORT_MINUTES = 3;
/** After a no, before the same session may ask again. */
export const REST_MS = 3 * 60 * 1000;
/** In the place of an app: everything. No program has this name. */
export const WHOLE_SCREEN = '*';

interface ConsentsDeps {
  /** There is something to end now, or less of it: a yes, or a question for one. */
  changed: () => void;
  now?: () => number;
}

/** A session that looks, for as long as its call goes on: its id may change meanwhile. */
export interface Follower {
  id: string;
  isAsking: boolean;
}

export class Consents {
  private readonly deps: ConsentsDeps;
  /** Until when, by app, by session. */
  private readonly given = new Map<string, Map<string, number>>();
  /** Those that look now, each by the id it has now. */
  private readonly followed = new Set<Follower>();
  /** When each session was told no. */
  private readonly refused = new Map<string, number>();

  constructor(deps: ConsentsDeps) {
    this.deps = deps;
  }

  /** Whether there is any that still lasts, or the user is asked for one. */
  get isAny(): boolean {
    return [...this.given.keys()].some((id) => this.hasSome(id)) || [...this.followed].some(({ isAsking }) => isAsking);
  }

  /** Whether this session may look at anything. */
  hasSome(sessionId: string): boolean {
    return [...(this.given.get(sessionId)?.values() ?? [])].some((until) => this.now() < until);
  }

  /** The same, or it waits for the user to say so: what is written to it now it may read with their yes. */
  isOpenTo(sessionId: string): boolean {
    return this.hasSome(sessionId) || [...this.followed].some(({ id, isAsking }) => isAsking && id === sessionId);
  }

  /** Does this for a session that looks, whose id may change before it is done. */
  async during<T>(sessionId: string, todo: (who: Follower) => Promise<T>): Promise<T> {
    const who = { id: sessionId, isAsking: false };
    this.followed.add(who);
    try {
      return await todo(who);
    } finally {
      this.followed.delete(who);
    }
  }

  /** The user is asked for it. */
  async whileAsking(who: Follower, ask: () => Promise<void>): Promise<void> {
    who.isAsking = true;
    this.deps.changed();
    try {
      await ask();
    } finally {
      who.isAsking = false;
      this.deps.changed();
    }
  }

  give(sessionId: string, app: string, minutes = CONSENT_MINUTES): void {
    const own = this.given.get(sessionId) ?? new Map<string, number>();
    own.set(app, this.now() + minutes * 60 * 1000);
    this.given.set(sessionId, own);
    this.deps.changed();
  }

  /** None lasts longer than this from now. */
  shorten(minutes: number): void {
    const latest = this.now() + minutes * 60 * 1000;
    for (const own of this.given.values()) for (const [app, until] of own) own.set(app, Math.min(until, latest));
  }

  takeBack(sessionId: string, app: string): void {
    this.given.get(sessionId)?.delete(app);
    this.deps.changed();
  }

  /** The user said no. */
  refuse(sessionId: string): void {
    this.refused.set(sessionId, this.now());
  }

  /** Whether that was only a moment ago. */
  rests(sessionId: string): boolean {
    const at = this.refused.get(sessionId);
    return at !== undefined && this.now() < at + REST_MS;
  }

  has(sessionId: string, app: string): boolean {
    return this.lasts(sessionId, app) || this.lasts(sessionId, WHOLE_SCREEN);
  }

  endThoseOf(sessionId: string): void {
    this.given.delete(sessionId);
    this.refused.delete(sessionId);
    this.deps.changed();
  }

  endAll(): void {
    this.given.clear();
    this.deps.changed();
  }

  /** A session changed its id. */
  rekey(from: string, to: string): void {
    const [own, refusedAt] = [this.given.get(from), this.refused.get(from)];
    this.given.delete(from);
    this.refused.delete(from);
    for (const who of this.followed) if (who.id === from) who.id = to;
    if (own) this.given.set(to, own);
    if (refusedAt !== undefined) this.refused.set(to, refusedAt);
  }

  private lasts(sessionId: string, app: string): boolean {
    const until = this.given.get(sessionId)?.get(app);
    return until !== undefined && this.now() < until;
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : performance.now();
  }
}
