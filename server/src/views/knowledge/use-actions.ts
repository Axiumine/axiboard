// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running what the user asks for: an error of an action shows as a notice, and a late answer to a question is dropped.
import { useCallback, useRef, useState } from 'react';
import { messageOf, useShell } from '../../ui/hooks';

export function useRun(): (job: () => Promise<unknown>) => void {
  const { dialogs } = useShell();
  return useCallback(
    (job) => {
      job().catch((error: unknown) => dialogs.notice(messageOf(error), 'error'));
    },
    [dialogs],
  );
}

export interface Answered<T> {
  readonly data: T | undefined;
  readonly error: string | null;
  readonly loading: boolean;
}

export interface Asking<T> extends Answered<T> {
  readonly ask: (job: () => Promise<T>) => void;
  readonly clear: () => void;
}

const NOTHING = { data: undefined, error: null, loading: false } as const;

/** Asks when the user says so: the last answer stays while the next one is read, and after an error. */
export function useAsked<T>(): Asking<T> {
  const [state, setState] = useState<Answered<T>>(NOTHING);
  const asked = useRef(0);
  const settle = useCallback((mine: number, next: Partial<Answered<T>>) => {
    if (mine === asked.current) setState((was) => ({ ...was, ...next, loading: false }));
  }, []);
  const ask = useCallback(
    (job: () => Promise<T>) => {
      const mine = ++asked.current;
      setState((was) => ({ ...was, error: null, loading: true }));
      job().then(
        (data) => settle(mine, { data }),
        (error: unknown) => settle(mine, { error: messageOf(error) }),
      );
    },
    [settle],
  );
  const clear = useCallback(() => {
    asked.current += 1;
    setState(NOTHING);
  }, []);
  return { ...state, ask, clear };
}
