// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether an agent's sessions work now or are only open: main counts the open ones, the window knows the busy ones.
import { fieldsOf } from '../../../common/unknown-values';
import { busyChanges } from '../../app/shell/busy-changes';
import { sessionBusyState, sessionMap } from '../../app/shell/state';
import { useValue } from '../../state/useStore';

export const isSessionBusy = (sessionId: string): boolean => sessionBusyState.get(sessionId) === true;

export const isAgentBusy = (agentId: string): boolean => [...sessionBusyState.keys()].some((id) => isSessionBusy(id) && fieldsOf(sessionMap().get(id)).agentId === agentId);

/** Draws the caller again when a session starts or stops working. */
export function useBusyChanges(): void {
  useValue(busyChanges);
}
