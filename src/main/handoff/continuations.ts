// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a start that was asked to continue another session is told of
// (app/open-terminal-launch.ts). Whoever keeps the links says so once, as the
// app starts (app/handoff-wiring.ts): the launch knows nothing of the database.
import { messageIn } from '../../common/unknown-values';

type Keep = (sessionId: string, options: Readonly<Record<string, unknown>>) => void;

export function createContinuations() {
  let keep: Keep | null = null;
  return {
    keepWith(kept: Keep): void {
      keep = kept;
    },
    /** A new session was started with these options. A failure is logged: the session is already running. */
    started(sessionId: string, options: Readonly<Record<string, unknown>> | null | undefined): void {
      try {
        keep?.(sessionId, options ?? {});
      } catch (err) {
        console.error('[handoff] could not keep what a session continues', messageIn(err));
      }
    },
  };
}

export const continuations = createContinuations();
