// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app still asks of another program as it quits. It is asked as the
// quit begins, and has mostly been done by the time the windows are closed.
// Where it has not, the app stays for what is left of half a second, and then
// goes without an answer. The database closes last, as ever: until then a
// session that ends may still write in it.

import { setTimeout as delay } from 'node:timers/promises';

const MOST_MS = 500;

export interface LastRequest {
  /** The app quits: it is asked now. */
  begin: () => void;
  /** The windows are closed: `close` ends the rest, now or once the wait is over. `exit` then ends the app, and asks nobody anything again. */
  end: (event: { preventDefault(): void }, close: () => void, exit: () => void) => void;
}

/** `ask` never rejects, and answers null when there is nothing to ask: the app then quits as if this were not here. */
export function lastRequest(ask: () => Promise<void> | null): LastRequest {
  let waits: Promise<void> | null = null;
  return {
    begin: () => {
      const asked = ask();
      if (asked)
        waits = Promise.race([asked, delay(MOST_MS)]).then(() => {
          waits = null;
        });
    },
    end: (event, close, exit) => {
      if (!waits) {
        close();
        return;
      }
      event.preventDefault();
      void waits.then(close).finally(exit);
    },
  };
}
