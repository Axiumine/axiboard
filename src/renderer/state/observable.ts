// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Change notification for the state the legacy pages mutate in place, read by
// React through useSyncExternalStore. A snapshot is a version number: it moves
// on every change, so a component re-renders and reads the current contents.

export type Listener = () => void;
export type Unsubscribe = () => void;

/** Something React can subscribe to: subscribe + getVersion. */
export interface Observable {
  subscribe(listener: Listener): Unsubscribe;
  getVersion(): number;
}

class Notifier implements Observable {
  private listeners = new Set<Listener>();
  private version = 0;

  subscribe(listener: Listener): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getVersion(): number {
    return this.version;
  }

  notify(): void {
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }
}

/**
 * A Map that tells its subscribers when it changes (set, delete, clear). It
 * is a real Map, so the legacy code that uses it (the shell's sessionMap, app/shell/state.ts) works
 * the same; a change made inside an entry (`map.get(id).title = x`) is not
 * seen: call touch() after it.
 */
export class ObservableMap<K, V> extends Map<K, V> implements Observable {
  // Map's constructor calls set() for initial entries, before fields exist:
  // the notifier is made on first use.
  private notifier?: Notifier;

  private get changes(): Notifier {
    if (!this.notifier) this.notifier = new Notifier();
    return this.notifier;
  }

  override set(key: K, value: V): this {
    super.set(key, value);
    this.changes.notify();
    return this;
  }

  override delete(key: K): boolean {
    const deleted = super.delete(key);
    if (deleted) this.changes.notify();
    return deleted;
  }

  override clear(): void {
    const had = this.size > 0;
    super.clear();
    if (had) this.changes.notify();
  }

  /** Tell subscribers an entry changed in place. */
  touch(): void {
    this.changes.notify();
  }

  subscribe(listener: Listener): Unsubscribe {
    return this.changes.subscribe(listener);
  }

  getVersion(): number {
    return this.changes.getVersion();
  }
}

/** One value with change notification (a reassigned value of the shell, app/shell/state.ts, kept in step by a setter). */
export class ObservableValue<T> implements Observable {
  private readonly changes = new Notifier();
  private value: T;

  constructor(value: T) {
    this.value = value;
  }

  get(): T {
    return this.value;
  }

  /** Set the value; subscribers hear of it only when it changed (Object.is). */
  set(value: T): void {
    if (Object.is(value, this.value)) return;
    this.value = value;
    this.changes.notify();
  }

  subscribe(listener: Listener): Unsubscribe {
    return this.changes.subscribe(listener);
  }

  getVersion(): number {
    return this.changes.getVersion();
  }
}

/**
 * Named change signals for legacy state that is not wrapped (a `let` that
 * the shell reassigns, app/shell/state.ts): legacy code calls `window.__ax.state.signals.notify(name)`
 * after it changes it, islands subscribe by name and read the value through
 * app/legacy.ts.
 */
export class Signals {
  private readonly byName = new Map<string, Notifier>();

  private of(name: string): Notifier {
    let notifier = this.byName.get(name);
    if (!notifier) {
      notifier = new Notifier();
      this.byName.set(name, notifier);
    }
    return notifier;
  }

  notify(name: string): void {
    this.of(name).notify();
  }

  /** The Observable of one name. */
  observe(name: string): Observable {
    const notifier = this.of(name);
    return { subscribe: (listener) => notifier.subscribe(listener), getVersion: () => notifier.getVersion() };
  }
}
