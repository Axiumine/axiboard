// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a codebase-memory-mcp session that let a request time out still
// lives. A call may take long on purpose (the index of a large repository), so
// a time-out alone proves nothing: the session is hung only when it has said
// nothing at all since the request went out, and does not answer a ping either.

interface Probe<P> {
  /** Asks the session `proc` for a ping; rejects with code 'cbm-timeout' when it does not answer in time. */
  ping: (proc: P) => Promise<unknown>;
  /** The session `proc` answers nothing. */
  hung: (proc: P) => void;
}

export function createLiveness<P>({ ping, hung }: Probe<P>) {
  let lines = 0;
  let probing = false;
  return {
    /** A line came from the session. */
    heard(): void {
      lines++;
    },
    /** How much the session has said so far; given back to `timedOut` for a request sent now. */
    count(): number {
      return lines;
    },
    /** A request sent when the session had said `heard` lines timed out. */
    async timedOut(proc: P, heard: number): Promise<void> {
      if (probing || lines > heard) return;
      probing = true;
      try {
        await ping(proc);
      } catch (err) {
        // Any other answer, an error included, shows it is there; one that exited is handled where it exits.
        if ((err as { code?: string }).code === 'cbm-timeout') hung(proc);
      } finally {
        probing = false;
      }
    },
  };
}
