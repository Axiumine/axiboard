// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sources of a project as this window has them. The main process reads and keeps them for every window; here is only
// when to ask it: for what is on screen, while the window can be seen.
//
// - The Overview opens: each source on screen is asked for once, however many widgets need it. The last answer stays until
//   the new one comes, and a source that no widget on screen needs waits for one. One that comes back on screen is asked for
//   when it is older than a minute.
// - What comes back in sight and is asked for is marked as earlier until its new answer: the widgets tell its time.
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
  /** It changed after it was asked for, or nobody looked for a while. */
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
  /** What each of those who look at the project has on screen. */
  readonly #shown = new Map<symbol, readonly SourceName[]>();
  #answers: Answers = {};

  constructor(projectId: string) {
    this.#projectId = projectId;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  readonly answers = (): Answers => this.#answers;

  /** The sources of what `viewer` has on screen, from now on, until it leaves. Each viewer has its own. */
  show(viewer: symbol, names: readonly SourceName[]): void {
    if (!this.#shown.size) this.#open();
    const before = this.#onScreen();
    this.#shown.set(viewer, names);
    this.#askFor((held, name) => !before.has(name) && isStale(held), { isBack: true });
  }

  leave(viewer: symbol): void {
    this.#shown.delete(viewer);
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
    this.#askFor(isStale, { isBack: true });
  }

  /** Time went by with the Overview in sight. */
  tick(): void {
    this.#askFor(({ askedAt }, name) => SOURCE_KINDS[name] === 'network' && Date.now() - askedAt >= NETWORK_MS);
  }

  /** Reads these now, whatever is known of them. */
  async readAgain(names: readonly SourceName[]): Promise<void> {
    await Promise.all(names.map(name => this.#force(name)));
  }

  /** Nobody looked until now: what this window has may have changed since. */
  #open(): void {
    for (const held of this.#held.values()) held.isOld = true;
    this.#markEarlier([...this.#held.keys()]);
  }

  #onScreen(): ReadonlySet<SourceName> {
    return new Set([...this.#shown.values()].flat());
  }

  /** Asks for what is on screen and was never read, changed, or `isDue`. */
  #askFor(isDue: (held: Held, name: SourceName) => boolean, { isBack = false } = {}): void {
    if (!isInSight()) return;
    const due = [...this.#onScreen()].filter((name) => {
      const held = this.#of(name);
      return !held.reading && (held.isOld || isDue(held, name));
    });
    if (isBack) this.#markEarlier(due);
    for (const name of due) void this.#read(name, this.#of(name), false);
  }

  #markEarlier(names: readonly SourceName[]): void {
    const marked = names.flatMap((name) => {
      const answer = this.#answers[name];
      return answer?.state === 'ready' ? [[name, { ...answer, isEarlier: true }]] : [];
    });
    if (marked.length) this.#keep(Object.fromEntries(marked) as Answers);
  }

  #keep(answers: Answers): void {
    this.#answers = { ...this.#answers, ...answers };
    for (const listener of [...this.#listeners]) listener();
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
      this.#keep({ [name]: answer });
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
