// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Factory tab remembers of the user's own doing (the open drawer, the Settings panel and its draft, the typed
// question, a composer with its text) outside the React root: the project page redraws its body, and so the root, whenever
// a plan or a project changes, and the user finds the tab as they left it. Kept by project id and a key; a value equal to
// the one the state starts from is not kept.
import { useCallback, useRef, useState } from 'react';

const values = new Map<string, unknown>();

const slotOf = (projectId: string, key: string): string => `${projectId}\u0000${key}`;

/** What `slot` holds, of the type of `like`: one key of one project holds one type, the one its view gives. */
function kept<T>(slot: string, like: T): T;
function kept(slot: string): unknown {
  return values.get(slot);
}

export type TabStateSetter<T> = (next: T | ((current: T) => T)) => void;

const isUpdater = <T>(next: T | ((current: T) => T)): next is (current: T) => T => typeof next === 'function';

/** `useState` whose value outlives the root: the next one for the same project and key starts from it. */
export function useTabState<T>(projectId: string, key: string, initial: T): [T, TabStateSetter<T>] {
  const slot = slotOf(projectId, key);
  const [value, setValue] = useState<T>(() => (values.has(slot) ? kept(slot, initial) : initial));
  const latest = useRef(value);
  latest.current = value;
  const set = useCallback<TabStateSetter<T>>(
    (next) => {
      const resolved = isUpdater(next) ? next(latest.current) : next;
      latest.current = resolved;
      if (Object.is(resolved, initial)) values.delete(slot);
      else values.set(slot, resolved);
      setValue(resolved);
    },
    [slot, initial],
  );
  return [value, set];
}

/** What a key is to hold when the tab is drawn next. */
export function keepTabState(projectId: string, key: string, value: unknown): void {
  values.set(slotOf(projectId, key), value);
}

/** Forget what a key held for the project: a composer that was sent. */
export function forgetTabState(projectId: string, key: string): void {
  values.delete(slotOf(projectId, key));
}

/** Forget everything (tests). */
export function resetTabState(): void {
  values.clear();
}
