// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hooks the forge views share: the pages of a view, a change sent to a forge, and reading again while something runs.
import { useCallback, useEffect, useRef, useState } from 'react';
import { escapeIsHeld, messageOf, useKeys, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';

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
  // A filtered list keeps its page: that Escape clears the filter.
  const goBack = (): void => {
    if (!escapeIsHeld()) back();
  };
  useKeys(focused, stack.length > 1 ? [{ key: 'escape', label: 'back', run: () => goBack() }] : []);
  return { stack, open, swap, back };
}

/** Whether the page is still there: what it asked may be answered after it was left. */
export function useStillHere(): () => boolean {
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  return useCallback(() => here.current, []);
}

/** What a forge answers to a change. */
export type Changed = { ok?: boolean | undefined; error?: string | undefined; message?: string | undefined };

export interface Change {
  /** True while a change is on its way: no other is sent. */
  readonly busy: boolean;
  /** Whether a change can be sent now, saying so when it cannot: asked before the user is asked for any text. */
  readonly ready: () => boolean;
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
  const ready = useCallback(() => {
    if (!running.current) return true;
    dialogs.notice('The last change is still on its way.', 'error');
    return false;
  }, [dialogs]);
  const send = useCallback<Change['send']>(
    async (change, said, failed) => {
      if (!ready()) return false;
      running.current = true;
      setBusy(true);
      dialogs.notice('Working…');
      try {
        const answer = await change();
        const ok = answer.ok !== false && !answer.error;
        // A forge's words, and what a push printed, are others' text.
        dialogs.notice(plainText(ok ? answer.message || said : answer.error || failed), ok ? 'info' : 'error');
        return ok;
      } catch (error) {
        dialogs.notice(plainText(messageOf(error)), 'error');
        return false;
      } finally {
        running.current = false;
        setBusy(false);
        done.current?.();
      }
    },
    [dialogs, ready],
  );
  return { busy, ready, send };
}

/**
 * Calls `run` every `ms` while `ms` is a number: what is read while a run or a job goes on. Not while `busy`: a new read
 * drops the one on its way, which would never be shown when it takes longer than `ms`.
 */
export function useEvery(ms: number | false, run: () => void, busy = false): void {
  const latest = useRef(run);
  latest.current = run;
  const waiting = useRef(busy);
  waiting.current = busy;
  useEffect(() => {
    if (ms === false) return undefined;
    const timer = setInterval(() => {
      if (!waiting.current) latest.current();
    }, ms);
    return () => clearInterval(timer);
  }, [ms]);
}
