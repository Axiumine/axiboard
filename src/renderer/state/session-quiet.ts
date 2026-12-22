// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions at work that have gone quiet, as main says them
// (session-quiet.ts): app/shell/ipc.ts writes them here and each mark reads its
// own. A minute that passes draws the marks there are, and nothing else.
import { useSyncExternalStore } from 'react';
import type { SessionQuiet } from '../../../shared/src/remote/dto';
import { ObservableMap } from './observable';

const known = new ObservableMap<string, SessionQuiet>();

/** `null`: it moves again, waits for the user or has ended. */
export function setSessionQuiet(sessionId: string, quiet: SessionQuiet | null): void {
  if (quiet) known.set(sessionId, quiet);
  else known.delete(sessionId);
}

/** What a snapshot says (get-session-states), unless an event already said something newer. */
export function seedSessionQuiet(sessionId: string, quiet: SessionQuiet): void {
  if (!known.has(sessionId)) setSessionQuiet(sessionId, quiet);
}

/** A fork or a detection: main says nothing when the value is the same under the new id. */
export function rekeySessionQuiet(oldId: string, newId: string): void {
  const quiet = known.get(oldId);
  if (!quiet) return;
  known.delete(oldId);
  known.set(newId, quiet);
}

/** `sessionId`: a mark drawn once (an Overview card's) gives a function, asked each time for the id its session has then. */
export function useSessionQuiet(sessionId: string | (() => string)): SessionQuiet | undefined {
  const read = (): SessionQuiet | undefined => known.get(typeof sessionId === 'function' ? sessionId() : sessionId);
  return useSyncExternalStore((listener) => known.subscribe(listener), read, read);
}
