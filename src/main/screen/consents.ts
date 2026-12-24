// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user let each session look at: an app, or all that is on the screen,
// for some minutes. It is kept in memory alone, and ends with the session, with
// the lock of the screen and with the app.

export const CONSENT_MINUTES = 10;
export const CONSENT_MS = CONSENT_MINUTES * 60 * 1000;
/** In the place of an app: everything. No program has this name. */
export const WHOLE_SCREEN = '*';

interface ConsentsDeps {
  /** There is a new one, until then. */
  given: (until: number) => void;
  now?: () => number;
}

export class Consents {
  private readonly deps: ConsentsDeps;
  /** Until when, by app, by session. */
  private readonly given = new Map<string, Map<string, number>>();

  constructor(deps: ConsentsDeps) {
    this.deps = deps;
  }

  give(sessionId: string, app: string): void {
    const own = this.given.get(sessionId) ?? new Map<string, number>();
    const until = this.now() + CONSENT_MS;
    own.set(app, until);
    this.given.set(sessionId, own);
    this.deps.given(until);
  }

  has(sessionId: string, app: string): boolean {
    return this.lasts(sessionId, app) || this.lasts(sessionId, WHOLE_SCREEN);
  }

  endThoseOf(sessionId: string): void {
    this.given.delete(sessionId);
  }

  endAll(): void {
    this.given.clear();
  }

  /** A session changed its id. */
  rekey(from: string, to: string): void {
    const own = this.given.get(from);
    if (!own) return;
    this.given.delete(from);
    this.given.set(to, own);
  }

  private lasts(sessionId: string, app: string): boolean {
    const until = this.given.get(sessionId)?.get(app);
    return until !== undefined && this.now() < until;
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }
}
