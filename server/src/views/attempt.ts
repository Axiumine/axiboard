// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Asking the engine to do something, and two things several views need: an answer that was refused is said, and a read
// that no event announces is made again every so often.
import { useEffect, useRef, useState } from 'react';
import { fieldsOf } from '../../../src/common/unknown-values';
import type { Dialogs } from '../ui/contract';
import { messageOf } from '../ui/hooks';

/** The words of an answer that says no, or null. */
export function refusalOf(answer: unknown): string | null {
  const { error } = fieldsOf(answer);
  return typeof error === 'string' && error ? error : null;
}

/** Runs `run`; what the computer refuses, or throws, is said. True when it was done. */
export async function attempt(dialogs: Dialogs, run: () => Promise<unknown>): Promise<boolean> {
  try {
    const why = refusalOf(await run());
    if (why === null) return true;
    dialogs.notice(why, 'error');
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
  }
  return false;
}

/** Calls the latest `tick` every `ms` for as long as the view is there. */
export function useEvery(ms: number, tick: () => void): void {
  const latest = useRef(tick);
  latest.current = tick;
  useEffect(() => {
    const timer = setInterval(() => latest.current(), ms);
    // It never keeps the program running by itself.
    timer.unref();
    return () => clearInterval(timer);
  }, [ms]);
}

/** The time, again every `ms`, so what says "5m ago" stays true. */
export function useNow(ms = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEvery(ms, () => setNow(Date.now()));
  return now;
}

/** One thing at a time: a second ctrl+s while the computer is still starting does nothing. */
export function useBusy() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const run = async (job: () => Promise<unknown>): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await job();
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, run };
}
