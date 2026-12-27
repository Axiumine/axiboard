// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Work that many events ask for, and that is worth doing once for all of them: the check of the session folders on the
// computer, the lists of sessions on a device. The first ask runs it at once; then it rests, and what is asked during
// the rest is one run at its end. So the last change is never lost, and a change after a quiet time never waits.

/** The timers of whoever uses it: this module has none of its own (it runs in Node, on a phone and in a page). */
interface Timers<T> {
  setTimeout(fn: () => void, ms: number): T;
  clearTimeout(timer: T): void;
}

interface RestingWork<T> {
  run: () => void;
  restMs: number;
  timers: Timers<T>;
  /** A run at the end of a rest that threw: nobody is there to catch it. */
  onError: (err: unknown) => void;
}

function atMostEvery<T>({ run, restMs, timers, onError }: RestingWork<T>) {
  let rest: { timer: T } | null = null;
  let asked = false;

  /** Forget the rest and what waits for its end. */
  function cancel(): void {
    if (rest) timers.clearTimeout(rest.timer);
    rest = null;
    asked = false;
  }

  function restOver(): void {
    rest = null;
    if (!asked) return;
    try {
      now();
    } catch (err) {
      onError(err);
    }
  }

  /** Run it whatever the rest: it stands for what was waiting too. */
  function now(): void {
    cancel();
    rest = { timer: timers.setTimeout(restOver, restMs) };
    run();
  }

  /** Run it now, or once at the end of the rest. */
  function ask(): void {
    if (rest) asked = true;
    else now();
  }

  return { ask, now, cancel };
}

export { atMostEvery };
