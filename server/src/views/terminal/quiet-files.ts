// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file that open_in_axiboard asked for while its terminal was being typed in opens once nothing was typed there for a
// while: the panel never narrows the terminal under the user's fingers.
import { holdFile, inUseFor, showHeld, type ShownFile } from '../../ui/agent-shows';
import type { Link } from '../../link/link';

export interface QuietFiles {
  /** Keeps the file until its terminal is quiet. */
  readonly hold: (sessionId: string, file: ShownFile) => void;
  /** The session got another id: its files wait under that one. */
  readonly rekey: (from: string, to: string) => void;
  readonly stop: () => void;
}

export function createQuietFiles(link: Link): QuietFiles {
  const timers = new Map<string, NodeJS.Timeout>();
  const later = (sessionId: string, ms: number): void => {
    const timer = setTimeout(() => wait(sessionId), ms);
    // It never keeps the program running by itself.
    timer.unref();
    timers.set(sessionId, timer);
  };
  const wait = (sessionId: string): void => {
    clearTimeout(timers.get(sessionId));
    const left = inUseFor(link, sessionId);
    if (left <= 0) {
      showHeld(link, sessionId);
      return;
    }
    later(sessionId, left);
  };
  return {
    hold: (sessionId, file) => {
      holdFile(link, sessionId, file);
      wait(sessionId);
    },
    rekey: (from, to) => {
      if (!timers.has(from)) return;
      clearTimeout(timers.get(from));
      timers.delete(from);
      // Never at once: what is held moves to the new id on the same event.
      later(to, Math.max(0, inUseFor(link, from)));
    },
    stop: () => {
      for (const timer of timers.values()) clearTimeout(timer);
    },
  };
}
