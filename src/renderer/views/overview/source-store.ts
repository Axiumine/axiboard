// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sources of a project as this window has them. The main process reads and keeps them for every window; here is only
// when to ask it: for what is on screen, while the window can be seen.
//
// - The Overview opens: each source on screen is asked for once, however many widgets need it. The last answer stays until
//   the new one comes, and a source that no widget on screen needs waits for one. One that comes back on screen is asked for
//   when it is older than a minute.
// - A source changed: it is asked for again when it is on screen, else when it comes there.
// - The window is hidden: nothing is asked. It can be seen again: what is older than a minute, or changed since.
// - Every five minutes in sight: the sources of the network, which have no event that says that they changed.
import { SOURCE_KINDS, type SourceAnswer, type SourceName } from '../../../../shared/src/overview/sources';
import type { WidgetInput } from '../../../../shared/src/overview/widget';
import { textIn } from '../../../common/unknown-values';

type Answers = WidgetInput['sources'];

/** What comes back in sight, a widget or the whole window, is asked for again when it is older than this. */
const FRESH_MS = 60_000;
const NETWORK_MS = 5 * 60_000;

interface Held {
  askedAt: number;
  /** It changed after it was asked for, or the Overview was closed since. */
  isOld: boolean;
  reading: Promise<void> | null;
  /** The forced read that follows the one in progress. */
  next: Promise<void> | null;
}

const isStale = ({ askedAt }: Held): boolean => Date.now() - askedAt > FRESH_MS;
const isInSight = (): boolean => document.visibilityState !== 'hidden';

/** A read that failed on its way here, over the last value there was. */
function failed(error: unknown, before: SourceAnswer<unknown> | undefined): SourceAnswer<unknown> {
  const message = textIn(error);
  if (before?.state === 'ready') return { state: 'error', message, last: { value: before.value, readAt: before.readAt } };
  return before?.state === 'error' ? { ...before, message } : { state: 'error', message };
}

export class SourceStore {
  readonly #projectId: string;
  readonly #held = new Map<SourceName, Held>();
  readonly #listeners = new Set<() => void>();
  #onScreen: readonly SourceName[] = [];
  #answers: Answers = {};

  constructor(projectId: string) {
    this.#projectId = projectId;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  readonly answers = (): Answers => this.#answers;

  /** The Overview opens: what this window heard of before may have changed since. */
  open(): void {
    for (const held of this.#held.values()) held.isOld = true;
  }

  /** The sources of the widgets on screen, from now on. */
  show(names: readonly SourceName[]): void {
    const before = this.#onScreen;
    this.#onScreen = names;
    this.#askFor((held, name) => !before.includes(name) && isStale(held));
  }

  changed(names: readonly SourceName[]): void {
    for (const name of names) {
      const held = this.#held.get(name);
      if (held) held.isOld = true;
    }
    this.#askFor(() => false);
  }

  /** The window can be seen again. */
  back(): void {
    this.#askFor(isStale);
  }

  /** Time went by with the Overview in sight. */
  tick(): void {
    this.#askFor(({ askedAt }, name) => SOURCE_KINDS[name] === 'network' && Date.now() - askedAt >= NETWORK_MS);
  }

  /** Reads these now, whatever is known of them. */
  async readAgain(names: readonly SourceName[]): Promise<void> {
    await Promise.all(names.map(name => this.#force(name)));
  }

  /** Asks for what is on screen and was never read, changed, or `isDue`. */
  #askFor(isDue: (held: Held, name: SourceName) => boolean): void {
    if (!isInSight()) return;
    for (const name of this.#onScreen) {
      const held = this.#of(name);
      if (!held.reading && (held.isOld || isDue(held, name))) void this.#read(name, held, false);
    }
  }

  #of(name: SourceName): Held {
    const held = this.#held.get(name) ?? { askedAt: 0, isOld: true, reading: null, next: null };
    this.#held.set(name, held);
    return held;
  }

  #force(name: SourceName): Promise<void> {
    const held = this.#of(name);
    if (held.next) return held.next;
    if (!held.reading) return this.#read(name, held, true);
    held.next = held.reading.then(() => {
      held.next = null;
      return this.#read(name, held, true);
    });
    return held.next;
  }

  #read(name: SourceName, held: Held, force: boolean): Promise<void> {
    held.isOld = false;
    held.askedAt = Date.now();
    held.reading = this.#ask(name, force).then((answer) => {
      held.reading = null;
      this.#answers = { ...this.#answers, [name]: answer };
      for (const listener of [...this.#listeners]) listener();
      // It changed while it was read; one that is about to be forced is read anyway.
      if (!held.next) this.#askFor(() => false);
    });
    return held.reading;
  }

  async #ask(name: SourceName, force: boolean): Promise<SourceAnswer<unknown>> {
    try {
      return await window.api.readOverviewSource(this.#projectId, name, { force });
    } catch (error) {
      return failed(error, this.#answers[name]);
    }
  }
}

/** The projects whose answers are kept for when their Overview is opened again. */
const KEPT = 6;
const stores = new Map<string, SourceStore>();

/** The store of a project, one for the window. */
export function sourcesOf(projectId: string): SourceStore {
  const store = stores.get(projectId) ?? new SourceStore(projectId);
  stores.delete(projectId);
  stores.set(projectId, store);
  for (const id of [...stores.keys()].slice(0, -KEPT)) stores.delete(id);
  return store;
}
