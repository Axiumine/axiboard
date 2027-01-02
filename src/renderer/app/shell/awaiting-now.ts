// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session awaits, or runs in the background, as it may be shown: not
// while it works, one of its subagents works or it asks the user something.
import { isAwaiting, useSessionAwaiting, type Awaited } from '../../state/session-awaiting';
import { useValue } from '../../state/useStore';
import { busyChanges } from './busy-changes';
import { attentionSessions, sessionBusyState, sessionSubagentState } from './state';

const isHidden = (id: string): boolean => attentionSessions.has(id) || !!sessionBusyState.get(id) || !!sessionSubagentState.get(id);

export const isAwaitingNow = (sessionId: string): boolean => isAwaiting(sessionId) && !isHidden(sessionId);

export function useAwaitingNow(sessionId: string | (() => string)): Awaited | undefined {
  const awaited = useSessionAwaiting(sessionId);
  useValue(busyChanges);
  const id = typeof sessionId === 'function' ? sessionId() : sessionId;
  return isHidden(id) ? undefined : awaited;
}
