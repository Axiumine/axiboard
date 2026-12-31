// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of every agent, kept for what is not their tab: the palette and the shortcuts.
import type { AgentAction } from '../../../../shared/src/agent-knowledge';
import { isList } from '../../../common/unknown-values';
import { ObservableValue } from '../../state/observable';
import { onAgentsChanged } from './agents-store';

export const allAgentActions = new ObservableValue<readonly AgentAction[]>([]);

/** The reads so far: an older one that answers late says nothing. */
let reads = 0;

export async function loadAllActions(): Promise<void> {
  reads += 1;
  const mine = reads;
  try {
    const actions = await window.api.getAgentActions(null);
    if (mine === reads && isList(actions)) allAgentActions.set(actions);
  } catch {
    /* the ones there are */
  }
}

/** Reads them now and at every change of the agents. */
export function syncAgentActions(): void {
  void loadAllActions();
  onAgentsChanged(() => void loadAllActions());
}
