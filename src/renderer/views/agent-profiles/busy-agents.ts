// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether an agent's sessions work now, await something or are only open: main counts the open ones, the window knows what each does.
import { fieldsOf } from '../../../common/unknown-values';
import { isAwaitingNow } from '../../app/shell/awaiting-now';
import { busyChanges } from '../../app/shell/busy-changes';
import { sessionBusyState, sessionMap } from '../../app/shell/state';
import { useValue } from '../../state/useStore';

export const isSessionBusy = (sessionId: string): boolean => sessionBusyState.get(sessionId) === true;

const isOfAgent = (sessionId: string, agentId: string): boolean => fieldsOf(sessionMap().get(sessionId)).agentId === agentId;

export const isAgentBusy = (agentId: string): boolean => [...sessionBusyState.keys()].some((id) => isSessionBusy(id) && isOfAgent(id, agentId));

/** One of its sessions waits for others, a time, checks or a file, whatever the rest do. */
export const isAgentAwaiting = (agentId: string): boolean => [...sessionMap().keys()].some((id) => isAwaitingNow(id) && isOfAgent(id, agentId));

/** Draws the caller again when a session starts or stops working, or awaiting. */
export function useBusyChanges(): void {
  useValue(busyChanges);
}
