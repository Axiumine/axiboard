// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A limit of time for work that may never end: a disk that is gone, a server that says nothing.
import { SourceError } from './reading';

export interface TimeLimit {
  /** The work's result, or an error once the time is over: what comes later is dropped. No work begins after the time, or after `end`. */
  within<T>(work: () => Promise<T>): Promise<T>;
  /** The work is done: the clock stops. */
  end(): void;
}

/** Starts the clock, one for all the work given to it. `late` is what the error says. */
export function startTimeLimit(ms: number, late: string): TimeLimit {
  let isOver = false;
  let timer: NodeJS.Timeout | undefined;
  const over = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      isOver = true;
      reject(new SourceError(late));
    }, ms);
    timer.unref();
  });
  // When the time ends between two works nobody waits for it.
  over.catch(() => undefined);

  return {
    async within(work) {
      if (isOver) throw new SourceError(late);
      return Promise.race([work(), over]);
    },
    end() {
      isOver = true;
      clearTimeout(timer);
    },
  };
}
