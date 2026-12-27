// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// source-store.ts — the sources of a project as an app has them. The main process reads and keeps them for every window and
// phone; here is only when to ask it: for what is on screen, while the app can be seen.
//
// - The Overview opens: each source on screen is asked for once, however many widgets need it. The last answer stays until
//   the new one comes, and a source that no widget on screen needs waits for one. One that comes back on screen is asked for
//   when it is older than a minute.
// - What comes back in sight and is asked for is marked as earlier until its new answer: the widgets tell its time.
// - A source changed: it is asked for again when it is on screen, else when it comes there.
// - The app is out of sight: nothing is asked. It can be seen again: what is older than a minute, or changed since.
// - While it is in sight, each at its own pace (sources.ts, paceOf): the sources of the network, those of the repositories that
//   are watched only while they are asked for, and the others that no event tells of.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { paceOf, WATCHED_SOURCES, type SourceAnswer, type SourceName } from './sources';
import type { WidgetInput } from './widget';

type Answers = WidgetInput['sources'];

interface SourceReader {
  /**
   * Asks the main process. It rejects when that failed; null when nobody could answer and `isInSight` says so by now: what
   * there is stays as it is, and is asked for again.
   */
  ask: (projectId: string, name: SourceName, force: boolean) => Promise<SourceAnswer<unknown> | null>;
  /** The app can be seen, and can ask. */
  isInSight: () => boolean;
  /** What a failure says. */
  textIn: (error: unknown) => string;
}

/** What comes back in sight, a widget or the whole app, is asked for again when it is older than this. */
const FRESH_MS = 60_000;
const MINUTE_MS = 60_000;
/** A timer may be early: what is due within this is due. A repository is not watched any more when it is asked for much later. */
const EARLY_MS = 1000;
const WATCHED_EARLY_MS = 10_000;

interface Held {
  askedAt: number;
  /** It changed after it was asked for, or nobody looked for a while. */
  isOld: boolean;
  reading: Promise<void> | null;
  /** The forced read that follows the one in progress. */
  next: Promise<void> | null;
}

const earlyMs = (name: SourceName): number => (WATCHED_SOURCES.has(name) ? WATCHED_EARLY_MS : EARLY_MS);
const isDue = ({ askedAt }: Held, name: SourceName): boolean => Date.now() - askedAt >= paceOf(name) - earlyMs(name);

/** How often to call `tick` while these are on screen: every minute, or more often for a source that is read more often. */
const tickOf = (names: readonly SourceName[]): number => Math.min(MINUTE_MS, ...names.map(paceOf));

const isStale = ({ askedAt }: Held): boolean => Date.now() - askedAt > FRESH_MS;

/** A read that failed on its way here, over the last value there was. */
function failed(message: string, before: SourceAnswer<unknown> | undefined): SourceAnswer<unknown> {
  if (before?.state === 'ready') return { state: 'error', message, last: { value: before.value, readAt: before.readAt } };
  return before?.state === 'error' ? { ...before, message } : { state: 'error', message };
}

class SourceStore {
  readonly #projectId: string;
  readonly #reader: SourceReader;
  #held = new Map<SourceName, Held>();
  readonly #listeners = new Set<() => void>();
  /** What each of those who look at the project has on screen. */
  readonly #shown = new Map<symbol, readonly SourceName[]>();
  #answers: Answers = {};

  constructor(projectId: string, reader: SourceReader) {
    this.#projectId = projectId;
    this.#reader = reader;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly answers = (): Answers => this.#answers;

  /** The sources of what `viewer` has on screen, from now on, until it leaves. Each viewer has its own. */
  show(viewer: symbol, names: readonly SourceName[]): void {
    if (!this.#shown.size) this.#age();
    const before = this.#onScreen();
    this.#shown.set(viewer, names);
    this.#askFor((held, name) => !before.has(name) && isStale(held), { isBack: true });
  }

  leave(viewer: symbol): void {
    this.#shown.delete(viewer);
  }

  /** Somebody looks at the project, or has its Overview open where it is not in sight. */
  get isInUse(): boolean {
    return this.#shown.size + this.#listeners.size > 0;
  }

  /** What there is was read from another computer: it goes, and what is on screen is asked for again. */
  reset(): void {
    this.#held = new Map();
    this.#answers = {};
    this.#keep({});
    this.#askFor(() => false);
  }

  changed(names: readonly SourceName[]): void {
    for (const name of names) {
      const held = this.#held.get(name);
      if (held) held.isOld = true;
    }
    this.#askFor(() => false);
  }

  /** The app can be seen again. */
  back(): void {
    this.#askFor(isStale, { isBack: true });
  }

  /** Nobody could say what changed for a while, and now they can again. */
  reconnected(): void {
    this.#age();
    this.#askFor(() => false);
  }

  /** Time went by with the Overview in sight. */
  tick(): void {
    this.#askFor(isDue);
  }

  /** Reads these now, whatever is known of them. */
  async readAgain(names: readonly SourceName[]): Promise<void> {
    await Promise.all(names.map((name) => this.#force(name)));
  }

  /** Nobody looked or heard until now: what there is may have changed since. */
  #age(): void {
    for (const held of this.#held.values()) held.isOld = true;
    this.#markEarlier([...this.#held.keys()]);
  }

  #onScreen(): ReadonlySet<SourceName> {
    return new Set([...this.#shown.values()].flat());
  }

  /** Asks for what is on screen and was never read, changed, or `isWanted`. */
  #askFor(isWanted: (held: Held, name: SourceName) => boolean, { isBack = false } = {}): void {
    if (!this.#reader.isInSight()) return;
    const due = [...this.#onScreen()].filter((name) => {
      const held = this.#of(name);
      return !held.reading && (held.isOld || isWanted(held, name));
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
      if (this.#held.get(name) !== held) return;
      if (answer) this.#keep({ [name]: answer });
      else held.isOld = true;
      // It changed while it was read; one that is about to be forced is read anyway.
      if (!held.next) this.#askFor(() => false);
    });
    return held.reading;
  }

  async #ask(name: SourceName, force: boolean): Promise<SourceAnswer<unknown> | null> {
    try {
      return await this.#reader.ask(this.#projectId, name, force);
    } catch (error) {
      return failed(this.#reader.textIn(error), this.#answers[name]);
    }
  }
}

/** The projects whose answers are kept for when their Overview is opened again. */
const KEPT = 6;

/** The stores of an app, one for each project. */
class SourceStores {
  readonly #reader: SourceReader;
  readonly #stores = new Map<string, SourceStore>();

  constructor(reader: SourceReader) {
    this.#reader = reader;
  }

  of(projectId: string): SourceStore {
    const store = this.#stores.get(projectId) ?? new SourceStore(projectId, this.#reader);
    this.#stores.delete(projectId);
    this.#stores.set(projectId, store);
    // One in use stays, however old: who has it would hear nothing more.
    for (const [id, one] of [...this.#stores].slice(0, -KEPT)) if (!one.isInUse) this.#stores.delete(id);
    return store;
  }

  /** The store of a project whose Overview was opened. */
  known(projectId: string): SourceStore | undefined {
    return this.#stores.get(projectId);
  }

  /** What they hold is of a computer that is not in use any more. */
  clear(): void {
    for (const [id, store] of [...this.#stores]) {
      if (store.isInUse) store.reset();
      else this.#stores.delete(id);
    }
  }
}

export type { SourceReader };
export { SourceStore, SourceStores, tickOf };
