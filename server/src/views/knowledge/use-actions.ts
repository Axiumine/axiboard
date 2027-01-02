// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running what the user asks for: an error of an action shows as a notice, and a late answer to a question is dropped.
import { useCallback } from 'react';
import { messageOf, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { createStore, perLink, useStore, type Store } from '../../ui/store';

/** What failed, as text: what codebase-memory-mcp and Git say comes from a repository. */
const saidOf = (error: unknown): string => plainText(messageOf(error));

export function useRun(): (job: () => Promise<unknown>) => void {
  const { dialogs } = useShell();
  return useCallback(
    (job) => {
      job().catch((error: unknown) => dialogs.notice(saidOf(error), 'error'));
    },
    [dialogs],
  );
}

export interface Answered<T> {
  readonly data: T | undefined;
  readonly error: string | null;
  readonly loading: boolean;
  /** Which question this is of: the answer of an older one is dropped. */
  readonly asked: number;
}

export type Asks<T> = Store<Answered<T>>;

const nothing = (asked: number): Answered<never> => ({ data: undefined, error: null, loading: false, asked });

/** Makes the hook that gives a question its answers, by engine and key: they are kept while the program runs. */
export function createAsks<T>(): (key: string) => Asks<T> {
  const all = perLink(() => new Map<string, Asks<T>>());
  return function useAsks(key) {
    const { link } = useShell();
    const mine = all(link);
    const asks = mine.get(key) ?? createStore<Answered<T>>(nothing(0));
    mine.set(key, asks);
    return asks;
  };
}

export interface Asking<T> extends Answered<T> {
  readonly ask: (job: () => Promise<T>) => void;
  readonly clear: () => void;
  /** Changes what was answered, as when a node of a graph is opened. */
  readonly put: (change: (was: T) => T) => void;
}

/**
 * Asks when the user says so: the last answer stays while the next one is read, and after an error. A view drawn anew
 * while a question is out has its answer when it comes.
 */
export function useAsked<T>(asks: Asks<T>): Asking<T> {
  const state = useStore(asks);
  const put = (change: (was: T) => T): void => asks.set((was) => (was.data === undefined ? was : { ...was, data: change(was.data) }));
  const settle = (mine: number, next: Partial<Answered<T>>): void => asks.set((was) => (was.asked === mine ? { ...was, ...next, loading: false } : was));
  const ask = (job: () => Promise<T>): void => {
    const mine = asks.get().asked + 1;
    asks.set((was) => ({ ...was, error: null, loading: true, asked: mine }));
    job().then(
      (data) => settle(mine, { data }),
      (error: unknown) => settle(mine, { error: saidOf(error) }),
    );
  };
  const clear = (): void => asks.set((was) => nothing(was.asked + 1));
  return { ...state, ask, clear, put };
}

interface Asked {
  readonly projectId: string;
  readonly folder: { readonly path: string };
}

type UseForm<F> = (key: string, first: () => F) => [F, (next: (was: F) => F) => void];

/**
 * What a tab that keeps what it asked and what was answered starts with, both kept by the folder it asks about: the
 * form, how to change it, and the answers.
 */
export function useKeptAsk<F extends object, R>({ projectId, folder }: Asked, useKeptForm: UseForm<F>, first: F, useKeptResult: (key: string) => Asks<R>) {
  const { link } = useShell();
  const at = { projectId, folder: folder.path };
  const key = `${projectId}\n${folder.path}`;
  const [form, keep] = useKeptForm(key, () => first);
  const result = useAsked(useKeptResult(key));
  const change = (patch: Partial<F>): void => keep((was) => ({ ...was, ...patch }));
  return { link, at, key, form, change, result };
}
