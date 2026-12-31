// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The squads of agents as main has them, for the Agents tab and for Settings › Agents & Squads.
import { useEffect } from 'react';
import type { SquadsState } from '../../../../shared/src/agent-squads';
import { textIn } from '../../../common/unknown-values';
import { ObservableValue } from '../../state/observable';
import { useIpcEvent } from '../../state/useIpcEvent';
import { onAgentsChanged } from './agents-store';

export interface SquadsData {
  /** null until they are read. */
  state: SquadsState | null;
  error: string;
}

export const squadsData = new ObservableValue<SquadsData>({ state: null, error: '' });

/** The reads so far: an older one that answers late says nothing. */
let reads = 0;

export async function loadSquads(): Promise<void> {
  reads += 1;
  const mine = reads;
  const tell = (data: SquadsData): void => {
    if (mine === reads) squadsData.set(data);
  };
  try {
    const state = await window.api.getAgentSquads();
    tell('error' in state ? { state: squadsData.get().state, error: state.error } : { state, error: '' });
  } catch (error) {
    tell({ state: squadsData.get().state, error: textIn(error) });
  }
}

const onSquadsChanged = (callback: () => void): (() => void) => window.api.onAgentSquadsChanged(callback);

/** Reads them now and at every change, of a squad or of an agent that may be in one. */
export function useSquadsSync(): void {
  const load = (): void => void loadSquads();
  useEffect(load, []);
  useIpcEvent(onSquadsChanged, load);
  useIpcEvent(onAgentsChanged, load);
}
