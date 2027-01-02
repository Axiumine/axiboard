// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session goes on with after its turn, in the few words of a row, as the desktop's mark: what it awaits and for
// how long, else what its CLI still runs in the background. Nothing while it works or asks something.
//
//   const words = awaitedWords(sessionId, data, Date.now());   // data: the live states and the marks (useLiveSessions)
import { awaitingShort, backgroundShort } from '@axiboard/shared/session-awaiting-text';
import { stateAfterTurn, type LiveState, type Notices } from '@axiboard/shared/session-rows';
import { plainText } from './plain-text';

interface Read {
  readonly live: Readonly<Record<string, LiveState>>;
  readonly notices: Notices;
}

const afterTurn = (sessionId: string, { live, notices }: Read): LiveState | undefined => stateAfterTurn(live[sessionId], notices.attention.has(sessionId));

/** Whether it waits for something else than the user, and nothing hides that. */
export const isAwaitingNow = (sessionId: string, read: Read): boolean => !!afterTurn(sessionId, read)?.awaiting;

/** What its CLI still runs in the background: the session itself has finished. Not said of one that awaits. */
export function backgroundWords(sessionId: string, read: Read, now: number): string | undefined {
  const state = afterTurn(sessionId, read);
  return !state?.awaiting && state?.background ? plainText(backgroundShort(state.background, now)) : undefined;
}

export function awaitedWords(sessionId: string, read: Read, now: number): string | undefined {
  const awaiting = afterTurn(sessionId, read)?.awaiting;
  return awaiting ? plainText(awaitingShort(awaiting, now)) : backgroundWords(sessionId, read, now);
}
