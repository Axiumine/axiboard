// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hooks the forge views share: the pages of a view, a change sent to a forge, and reading again while something runs.
import { useCallback, useEffect, useRef, useState } from 'react';
import { messageOf, useKeys, useShell } from '../../ui/hooks';

export interface Pages<P> {
  /** Every page open, the one on screen last. */
  readonly stack: readonly P[];
  readonly open: (page: P) => void;
  /** Puts `page` in place of the one on screen. */
  readonly swap: (page: P) => void;
  readonly back: () => void;
}

/** The pages of a view, one over the other: escape goes back to the one before. */
export function usePages<P>(first: () => readonly P[], focused: boolean): Pages<P> {
  const [stack, setStack] = useState<readonly P[]>(first);
  const open = useCallback((page: P) => setStack((was) => [...was, page]), []);
  const swap = useCallback((page: P) => setStack((was) => [...was.slice(0, -1), page]), []);
  const back = useCallback(() => setStack((was) => (was.length > 1 ? was.slice(0, -1) : was)), []);
  useKeys(focused, stack.length > 1 ? [{ key: 'escape', label: 'back', run: back }] : []);
  return { stack, open, swap, back };
}

/** What a forge answers to a change. */
export type Changed = { ok?: boolean | undefined; error?: string | undefined; message?: string | undefined };

export interface Change {
  /** True while a change is on its way: no other is sent. */
  readonly busy: boolean;
  /**
   * Sends a change and says what happened: the forge's message or `done`, else its error or `failed`.
   * Resolves whether it was done.
   */
  readonly send: (change: () => Promise<Changed>, done: string, failed: string) => Promise<boolean>;
}

export function useChange(after?: () => void): Change {
  const { dialogs } = useShell();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const done = useRef(after);
  done.current = after;
  const send = useCallback<Change['send']>(
    async (change, said, failed) => {
      if (running.current) return false;
      running.current = true;
      setBusy(true);
      dialogs.notice('Working…');
      try {
        const answer = await change();
        const ok = answer.ok !== false && !answer.error;
        dialogs.notice(ok ? answer.message || said : answer.error || failed, ok ? 'info' : 'error');
        return ok;
      } catch (error) {
        dialogs.notice(messageOf(error), 'error');
        return false;
      } finally {
        running.current = false;
        setBusy(false);
        done.current?.();
      }
    },
    [dialogs],
  );
  return { busy, send };
}

/** Calls `run` every `ms` while `ms` is a number: what is read while a run or a job goes on. */
export function useEvery(ms: number | false, run: () => void): void {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (ms === false) return undefined;
    const timer = setInterval(() => latest.current(), ms);
    return () => clearInterval(timer);
  }, [ms]);
}
