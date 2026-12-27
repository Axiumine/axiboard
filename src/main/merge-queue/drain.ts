// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The drain of one repository: one at a time, only while something is queued, started again after a failure a few
// times and ever later. What a drain cannot move (nothing lands, or it waits for approval) is not tried again until
// the queue changes.

import { messageOf } from '../../common/unknown-values';
import { QueueError } from './engine';
import type { DrainResult, QueueEngine, QueueStatus } from './engine';

export type DrainState = 'idle' | 'running' | 'retrying' | 'awaiting-approval' | 'stopped';

/** How long after each failure in a row the drain starts again; after the last it gives up. */
const RETRY_DELAYS_MS: readonly number[] = [5_000, 15_000, 45_000, 120_000];

export interface DrainOptions {
  engine: Pick<QueueEngine, 'drain'>;
  folder: string;
  /** A drain started, ended or gave up. */
  changed: () => void;
  /** How long to wait after each failure in a row. */
  delays: readonly number[] | undefined;
}

export class Drain {
  state: DrainState = 'idle';
  error: string | null = null;
  readonly #options: DrainOptions;
  #abort: AbortController | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #failures = 0;
  /** The queued entries a drain was left with. */
  #settled: string | null = null;
  /** The entries a paused queue was drained for, to take them out of a verification nobody runs. */
  #recovered: string | null = null;
  #stopped = false;

  constructor(options: DrainOptions) {
    this.#options = options;
  }

  get running(): boolean {
    return this.#abort !== null;
  }

  /** Starts a drain when the queue has something for one. */
  consider(status: QueueStatus): void {
    const pending = status.entries
      .filter((entry) => entry.state === 'queued' || entry.state === 'verifying')
      .map((entry) => entry.id)
      .join(' ');
    if (!pending) this.reset();
    if (!status.paused) this.#recovered = null;
    if (!pending || this.#abort || this.#timer || this.#stopped || pending === this.#settled) return;
    if (status.paused && !this.#recovers(status, pending)) return;
    void this.#run(pending, false);
  }

  /**
   * A batch cut short while the queue is paused stays in verification on disk, and only a drain puts it back: the
   * program does that before it looks at the pause, and verifies nothing then.
   */
  #recovers({ entries }: QueueStatus, pending: string): boolean {
    if (this.#recovered === pending || !entries.some((entry) => entry.state === 'verifying')) return false;
    this.#recovered = pending;
    return true;
  }

  /** Verifies again and pushes the batch that waits for approval. Throws at once when a drain is running. */
  approve(): Promise<void> {
    if (this.#abort || this.#stopped) throw new QueueError('busy', 'The queue is being verified. Try again when it has finished.');
    const pending = this.#settled;
    this.reset();
    return this.#run(pending ?? '', true);
  }

  /** Forgets the failures: the next look at the queue starts afresh. */
  reset(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#failures = 0;
    this.#settled = null;
    this.#recovered = null;
    this.error = null;
    if (!this.#abort) this.state = 'idle';
  }

  stop(): void {
    this.reset();
    this.#stopped = true;
    this.#abort?.abort();
  }

  async #run(pending: string, push: boolean): Promise<void> {
    const { engine, folder, changed } = this.#options;
    const abort = new AbortController();
    this.#abort = abort;
    this.state = 'running';
    changed();
    try {
      this.#done(pending, await engine.drain(folder, { signal: abort.signal, ...(push ? { push } : {}) }));
    } catch (err) {
      this.#failed(pending, err);
    }
    this.#abort = null;
    changed();
  }

  #done(pending: string, { awaitingApproval, paused, landed, rejected }: DrainResult): void {
    this.#failures = 0;
    this.error = null;
    if (awaitingApproval || (!paused && !landed.length && !rejected.length)) this.#settled = pending;
    this.state = awaitingApproval ? 'awaiting-approval' : 'idle';
  }

  #failed(pending: string, err: unknown): void {
    if (this.#stopped) return;
    const delays = this.#options.delays ?? RETRY_DELAYS_MS;
    // Another drain holds the repository: that is no failure of this one.
    const busy = err instanceof QueueError && err.code === 'busy';
    const recovering = this.#recovered === pending;
    // Whoever holds the repository puts the entries back.
    if (recovering && busy) {
      this.state = 'idle';
      return;
    }
    if (recovering) this.#recovered = null;
    if (!busy) this.#failures += 1;
    this.error = messageOf(err);
    const delay = delays.at(busy ? 0 : this.#failures - 1);
    if (delay === undefined) {
      this.#settled = pending;
      this.state = 'stopped';
      return;
    }
    this.state = 'retrying';
    this.#timer = setTimeout(() => {
      this.#timer = null;
    }, delay);
  }
}
