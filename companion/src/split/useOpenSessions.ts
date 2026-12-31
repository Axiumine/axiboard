// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { sessionState, type Session } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import { useSessionsById } from './useSessionsById';

/** Every session that is open, in the order the computer lists them. */
export function useOpenSessions(): Session[] {
  const live = useConnection((s) => s.live);
  return [...useSessionsById().values()].filter((session) => sessionState(live[session.sessionId]) !== 'idle');
}
