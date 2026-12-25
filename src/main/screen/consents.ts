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
  /** There is a new one, for this long. */
  given: (ms: number) => void;
  now?: () => number;
}

export class Consents {
  private readonly deps: ConsentsDeps;
  /** Until when, by app, by session. */
  private readonly given = new Map<string, Map<string, number>>();
  /** The sessions that wait for the user's answer, each by the id it has now. */
  private readonly asking = new Set<{ id: string }>();
  /** When each session was told no. */
  private readonly refused = new Map<string, number>();

  constructor(deps: ConsentsDeps) {
    this.deps = deps;
  }

  /** Whether there is any that still lasts. */
  get isAny(): boolean {
    return [...this.given.keys()].some(id => this.hasSome(id));
  }

  /** Whether this session may look at anything. */
  hasSome(sessionId: string): boolean {
    return [...this.given.get(sessionId)?.values() ?? []].some(until => this.now() < until);
  }

  /** The same, or it waits for the user to say so: what is written to it now it may read with their yes. */
  isOpenTo(sessionId: string): boolean {
    return this.hasSome(sessionId) || [...this.asking].some(({ id }) => id === sessionId);
  }

  /** Asks for this session, whose id may change before the answer comes. */
  async whileAsking(sessionId: string, ask: (idNow: () => string) => Promise<void>): Promise<void> {
    const turn = { id: sessionId };
    this.asking.add(turn);
    try { await ask(() => turn.id); } finally { this.asking.delete(turn); }
  }

  give(sessionId: string, app: string, minutes = CONSENT_MINUTES): void {
    const own = this.given.get(sessionId) ?? new Map<string, number>();
    const ms = minutes * 60 * 1000;
    own.set(app, this.now() + ms);
    this.given.set(sessionId, own);
    this.deps.given(ms);
  }

  takeBack(sessionId: string, app: string): void {
    this.given.get(sessionId)?.delete(app);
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
  }

  endAll(): void {
    this.given.clear();
  }

  /** A session changed its id. */
  rekey(from: string, to: string): void {
    const [own, refusedAt] = [this.given.get(from), this.refused.get(from)];
    this.endThoseOf(from);
    for (const turn of this.asking) if (turn.id === from) turn.id = to;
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
