// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What only the terminal interface keeps of its own, in <data>/server/interface.json: the prefix, the shortcuts, and
// what a screen chooses to remember. A screen declares its key next to itself, with its default, and reads it with
// usePreference:
//
//   const COLUMNS = preference('columns.git', 3, (stored) => (typeof stored === 'number' ? stored : undefined));
//   const [columns, setColumns] = usePreference(COLUMNS);
//
// A change is on screen at once, and in the file after a short pause or when the program ends. A value that is an object
// may be a new one at each draw: it is not one for an effect to watch.
import { createContext, useContext } from 'react';
import { createKeptFile, type KeptFile } from './kept-file';
import { useStore } from './store';

export interface Preference<T> {
  /** Its name in the file: '<area>.<what>', or one word for what the shell keeps. */
  readonly key: string;
  readonly fallback: T;
  /** The stored value as it should be, or undefined for one that is none. */
  readonly read: (stored: unknown) => T | undefined;
}

export const preference = <T>(key: string, fallback: T, read: Preference<T>['read']): Preference<T> => ({ key, fallback, read });

export interface Preferences {
  /** What the file holds: also the keys this version does not know, which stay. */
  readonly kept: KeptFile;
  readonly get: <T>(of: Preference<T>) => T;
  readonly set: <T>(of: Preference<T>, value: T) => void;
}

/** With no file they are kept in memory alone; without `writes`, a change stays in memory. */
export function createPreferences(file: string | null, pause?: number, writes?: boolean): Preferences {
  const kept = createKeptFile(file, pause, writes);
  return {
    kept,
    get: ({ key, fallback, read }) => {
      const value = read(kept.get()[key]);
      return value === undefined ? fallback : value;
    },
    set: ({ key }, value) => kept.set((was) => ({ ...was, [key]: value })),
  };
}

export const PreferencesContext = createContext<Preferences>(createPreferences(null));

/** A preference and how to change it: what shows it is drawn again when it changes. */
export function usePreference<T>(of: Preference<T>): readonly [T, (value: T) => void] {
  const preferences = useContext(PreferencesContext);
  useStore(preferences.kept);
  return [preferences.get(of), (value) => preferences.set(of, value)];
}

/**
 * A preference of one record for each of the newest `most` ids, as sessions: what is kept, what is no record left out,
 * and how one more is remembered, last.
 */
export function keptById<T extends object>(key: string, is: (value: unknown) => value is T, most: number) {
  const isEntry = (entry: [string, unknown]): entry is [string, T] => is(entry[1]);
  const kept = preference<Readonly<Record<string, T>>>(key, {}, (stored) => (is(stored) ? Object.fromEntries(Object.entries(stored).filter(isEntry)) : undefined));
  const remember = (preferences: Preferences, id: string, value: T): void => {
    const others = Object.entries(preferences.get(kept)).filter(([other]) => other !== id);
    preferences.set(kept, Object.fromEntries([...others, [id, value] as const].slice(-most)));
  };
  return { kept, remember };
}
