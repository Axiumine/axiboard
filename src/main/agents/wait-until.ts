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
    // One "continue" a session: the newer takes the place of the older.
    if (spec.kind === 'continue') for (const old of all.filter((one) => one.sessionId === sessionId && one.spec.kind === 'continue')) this.cancel(old.id);
    else if (all.filter((one) => one.sessionId === sessionId).length >= MOST_WAITS_PER_SESSION) return { error: `This session already waits for ${MOST_WAITS_PER_SESSION} things.` };
    if (all.length >= MOST_WAITS) return { error: `Too many sessions wait already (${MOST_WAITS}).` };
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
      for (const wait of this.list()) await this.#look(wait);
    } finally {
      this.#isLooking = false;
    }
  }

  async #look(wait: Wait): Promise<void> {
    const { probes, now, wake, log } = this.#deps;
    try {
      // The user went on by hand: there is nothing left to continue. A request the limit refuses is over too soon to be seen.
      if (wait.spec.kind === 'continue' && probes.sessionState(wait.sessionId) === 'working' && now() - wait.createdAt >= TICK_MS * 2) {
        this.cancel(wait.id);
        return;
      }
      const news = await waitNews(wait.spec, probes, { createdAt: wait.createdAt, now: now() });
      const said = news ?? (now() >= wait.expiresAt ? `The time limit is reached; you were waiting ${describeWait(wait.spec)}.` : null);
      // Cancelled while it was looked at: nothing is said.
      if (said !== null && this.cancel(wait.id)) await wake(wait, said);
    } catch (err) {
      log.error(`[waits] ${wait.id} could not be looked at`, err);
    }
  }
}
