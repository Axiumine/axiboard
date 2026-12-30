// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { request } from '@/store/connection';

// Tells when the computer took back the size "Fit to phone" gave a terminal. It
// says each new size of a terminal (terminal-size, or a replay's), whoever asked
// for it, so the phone compares it with its own last request.

export interface FitWatch {
  /** Asks the computer to give the terminal this size. */
  ask(sessionId: string, cols: number, rows: number): void;
  /** The computer said the terminal's size: true, once, when it is not the one it gave this phone. */
  sized(cols: unknown, rows: unknown): boolean;
  /** The phone let its size go by itself. */
  forget(): void;
}

export function createFitWatch(): FitWatch {
  let asking = 0;
  let turn = 0;
  let given: { cols: number; rows: number } | null = null;
  return {
    ask(sessionId, cols, rows) {
      const mine = turn;
      asking += 1;
      request('fit-terminal', [sessionId, cols, rows])
        .then(() => {
          if (mine === turn) given = { cols, rows };
        })
        .catch(() => {})
        .finally(() => {
          asking -= 1;
        });
    },
    sized(cols, rows) {
      // With a request unanswered, the size said may be the one an earlier request asked for.
      if (asking || !given || typeof cols !== 'number' || typeof rows !== 'number') return false;
      if (cols === given.cols && rows === given.rows) return false;
      given = null;
      return true;
    },
    forget() {
      turn += 1;
      given = null;
    },
  };
}
