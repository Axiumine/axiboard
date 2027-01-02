// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each session awaits, and what its CLI runs in the background, as main
// says them (session-awaiting.ts). Main says it while the session works too:
// what hides it is for who shows it (app/shell/awaiting-now.ts).
import { useSyncExternalStore } from 'react';
import type { SessionAwaiting, SessionBackground } from '../../../shared/src/remote/dto';
import { ObservableMap } from './observable';

/** At least one of the two. */
export type Awaited = { awaiting: SessionAwaiting; background: SessionBackground | null } | { awaiting: null; background: SessionBackground };

const known = new ObservableMap<string, Awaited>();

export function setSessionAwaiting(sessionId: string, awaiting: SessionAwaiting | null, background: SessionBackground | null): void {
  if (awaiting) known.set(sessionId, { awaiting, background });
  else if (background) known.set(sessionId, { awaiting, background });
  else known.delete(sessionId);
}

/** Whether main has said something of it. */
export const isHeard = (sessionId: string): boolean => known.has(sessionId);

/** Also while it works, which is for who asks to look at. */
export const isAwaiting = (sessionId: string): boolean => !!known.get(sessionId)?.awaiting;

/** Whether the end of its turn is no end, as it awaits something: the end of an answer to the user is one. */
export const holdsItsEnd = (sessionId: string): boolean => isAwaiting(sessionId) && !known.get(sessionId)?.awaiting?.answering;

/** A fork or a detection: main says nothing when the value is the same under the new id. */
export function rekeySessionAwaiting(oldId: string, newId: string): void {
  const awaited = known.get(oldId);
  if (!awaited) return;
  known.delete(oldId);
  known.set(newId, awaited);
}

/** `sessionId`: a function for a mark drawn once, as session-quiet.ts has it. */
export function useSessionAwaiting(sessionId: string | (() => string)): Awaited | undefined {
  const read = (): Awaited | undefined => known.get(typeof sessionId === 'function' ? sessionId() : sessionId);
  return useSyncExternalStore((listener) => known.subscribe(listener), read, read);
}
