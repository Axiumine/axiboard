// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tokens in the context of each open session, as main says them
// (context-usage.ts): app/shell/ipc.ts writes them here and each bar reads its
// own, so a new value draws that bar again and nothing else.
import { useSyncExternalStore } from 'react';
import type { ContextUsage } from '../../../shared/src/remote/dto';
import { ObservableMap } from './observable';

const known = new ObservableMap<string, ContextUsage>();

/** `null`: not known any more (switched off, compacted, ended). */
export function setSessionContext(sessionId: string, context: ContextUsage | null): void {
  if (context) known.set(sessionId, context);
  else known.delete(sessionId);
}

/** The tokens in a session's context; null when they are not known. */
export const contextTokensOf = (sessionId: string): number | null => known.get(sessionId)?.tokens ?? null;

/** What a snapshot says (get-session-states), unless an event already said something newer. */
export function seedSessionContext(sessionId: string, context: ContextUsage): void {
  if (!known.has(sessionId)) setSessionContext(sessionId, context);
}

/** A fork or a detection: main says nothing when the value is the same under the new id. */
export function rekeySessionContext(oldId: string, newId: string): void {
  const context = known.get(oldId);
  if (!context) return;
  known.delete(oldId);
  known.set(newId, context);
}

/**
 * The context of a session, drawn again when it changes. A bar drawn once (an
 * Overview card's) gives a function, asked each time for the id its session has then.
 */
export function useSessionContext(sessionId: string | (() => string)): ContextUsage | undefined {
  const read = (): ContextUsage | undefined => known.get(typeof sessionId === 'function' ? sessionId() : sessionId);
  return useSyncExternalStore((listener) => known.subscribe(listener), read, read);
}
