// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The waits of sessions (the wait_until tool, and Continue at the reset): kept in the database, so that a restart of the
// app keeps them, looked at every half a minute without any model, and each ended by a message to its session.

import type Database from 'better-sqlite3';
import { describeWait, waitNews, type WaitProbes, type WaitSpec } from './wait-conditions';

export interface Wait {
  id: string;
  sessionId: string;
  projectId: string | null;
  spec: WaitSpec;
  createdAt: number;
  expiresAt: number;
}

export interface WaitsDeps {
  db: Database.Database;
  probes: WaitProbes;
  /** Tells the session; `timedOut` when the time it gave ran out first. */
  wake: (wait: Wait, news: string) => void | Promise<void>;
  changed: () => void;
  now: () => number;
  newId: () => string;
  log: { error(...args: unknown[]): void };
}

export const MOST_WAITS_PER_SESSION = 3;
export const MOST_WAITS = 30;
export const TICK_MS = 30_000;

type Row = Omit<Wait, 'spec'> & { spec: string };

export class Waits {
  readonly #deps: WaitsDeps;
  #isLooking = false;

  constructor(deps: WaitsDeps) {
    this.#deps = deps;
  }

  list(): Wait[] {
    const rows = this.#deps.db.prepare<[], Row>('SELECT id, sessionId, projectId, spec, createdAt, expiresAt FROM agent_waits ORDER BY createdAt').all();
    return rows.map(({ spec, ...row }) => ({ ...row, spec: JSON.parse(spec) as WaitSpec }));
  }

  add(sessionId: string, projectId: string | null, { spec, lasts }: { spec: WaitSpec; lasts: number }): { wait: Wait } | { error: string } {
    const { db, now, newId, changed } = this.#deps;
    const all = this.list();
    const own = all.filter((one) => one.sessionId === sessionId);
    // One "continue" a session: the newer takes the place of the older, which stays when the newer is refused.
    const replaced = spec.kind === 'continue' ? own.filter((one) => one.spec.kind === 'continue') : [];
    if (spec.kind !== 'continue' && own.length >= MOST_WAITS_PER_SESSION) return { error: `This session already waits for ${MOST_WAITS_PER_SESSION} things.` };
    if (all.length - replaced.length >= MOST_WAITS) return { error: `Too many sessions wait already (${MOST_WAITS}).` };
    for (const old of replaced) this.cancel(old.id);
    const wait: Wait = { id: newId(), sessionId, projectId, spec, createdAt: now(), expiresAt: now() + lasts };
    db.prepare<[string, string, string | null, string, number, number]>('INSERT INTO agent_waits (id, sessionId, projectId, spec, createdAt, expiresAt) VALUES (?, ?, ?, ?, ?, ?)').run(wait.id, sessionId, projectId, JSON.stringify(spec), wait.createdAt, wait.expiresAt);
    changed();
    return { wait };
  }

  cancel(id: string): boolean {
    const { changes } = this.#deps.db.prepare<[string]>('DELETE FROM agent_waits WHERE id = ?').run(id);
    if (changes) this.#deps.changed();
    return changes > 0;
  }

  /** A session is known under another id now: the one that waits, or the one waited for. */
  rekey(from: string, to: string): void {
    const { db } = this.#deps;
    db.prepare<[string, string]>('UPDATE agent_waits SET sessionId = ? WHERE sessionId = ?').run(to, from);
    db.prepare<[string, string]>("UPDATE agent_waits SET spec = json_set(spec, '$.sessionId', ?) WHERE json_extract(spec, '$.sessionId') = ?").run(to, from);
  }

  /** Looks at each wait once; a look that is still going is not doubled. */
  async tick(): Promise<void> {
    if (this.#isLooking) return;
    this.#isLooking = true;
    try {
      for (const { id } of this.list()) await this.#look(id);
    } finally {
      this.#isLooking = false;
    }
  }

  /** The wait as it is now: an earlier one may have taken long, and its session changed id meanwhile. */
  #current(id: string): Wait | undefined {
    return this.list().find((one) => one.id === id);
  }

  /** A probe that fails says nothing: the time limit still ends the wait. */
  async #news(wait: Wait): Promise<string | null> {
    const { probes, now, log } = this.#deps;
    try {
      return await waitNews(wait.spec, probes, { createdAt: wait.createdAt, now: now() });
    } catch (err) {
      log.error(`[waits] ${wait.id} could not be looked at`, err);
      return null;
    }
  }

  /** The user went on by hand: nothing is left to continue. A request the limit refuses is over too soon to be seen. */
  #isContinuedByHand({ spec, sessionId, createdAt }: Wait): boolean {
    const { probes, now } = this.#deps;
    return spec.kind === 'continue' && probes.sessionState(sessionId) === 'working' && now() - createdAt >= TICK_MS * 2;
  }

  async #look(id: string): Promise<void> {
    const { now, wake, log } = this.#deps;
    try {
      const wait = this.#current(id);
      if (!wait) return;
      if (this.#isContinuedByHand(wait)) {
        this.cancel(id);
        return;
      }
      const news = await this.#news(wait);
      const said = news ?? (now() >= wait.expiresAt ? `The time limit is reached; you were waiting ${describeWait(wait.spec)}.` : null);
      // Cancelled while it was looked at: nothing is said. Its session is told under the id it has now.
      const latest = this.#current(id);
      if (said !== null && latest && this.cancel(id)) await wake(latest, said);
    } catch (err) {
      log.error(`[waits] ${id} could not be looked at`, err);
    }
  }
}
