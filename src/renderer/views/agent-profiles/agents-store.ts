// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent profiles as main has them: the list, read again at every 'agent-profiles-changed', and one profile with its
// instructions for the page.
import { useCallback, useEffect, useState } from 'react';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { textIn } from '../../../common/unknown-values';
import { useIpcEvent } from '../../state/useIpcEvent';
import { agentsData } from './agents-view-state';

/** The reads of the list so far: an older one that answers late says nothing. */
let reads = 0;

export async function loadAgents(): Promise<void> {
  reads += 1;
  const mine = reads;
  const failed = (error: string) => ({ status: 'error' as const, rows: agentsData.get().rows, error });
  try {
    const rows = await window.api.getAgentProfiles();
    if (mine === reads) agentsData.set(Array.isArray(rows) ? { status: 'ready', rows, error: '' } : failed('No answer'));
  } catch (error) {
    if (mine === reads) agentsData.set(failed(textIn(error)));
  }
}

/** The event of a changed profile, as one function for every subscriber. */
export const onAgentsChanged = (callback: (profileId: string | null) => void): (() => void) => window.api.onAgentProfilesChanged(callback);

/** Reads the list now and at every change. One component of the page does it: the list. */
export function useAgentsSync(): void {
  useEffect(() => {
    void loadAgents();
  }, []);
  useIpcEvent(onAgentsChanged, () => {
    void loadAgents();
  });
}

export interface LoadedProfile {
  /** null while it is read, and when it could not be. */
  profile: AgentProfile | null;
  error: string;
  reload: () => void;
}

interface Read {
  id: string;
  profile: AgentProfile | null;
  error: string;
}

async function readProfile(id: string): Promise<Read> {
  try {
    const profile = await window.api.getAgentProfile(id);
    if (profile && 'error' in profile) return { id, profile: null, error: String(profile.error) };
    return { id, profile, error: profile ? '' : 'This agent is no longer there.' };
  } catch (error) {
    return { id, profile: null, error: textIn(error) };
  }
}

/** One agent with its instructions, read again when it changes. */
export function useAgentProfile(id: string): LoadedProfile {
  const [read, setRead] = useState<Read>({ id, profile: null, error: '' });
  const [again, setAgain] = useState(0);
  const reload = useCallback(() => setAgain((count) => count + 1), []);
  useEffect(() => {
    let isCurrent = true;
    void readProfile(id).then((next) => {
      if (isCurrent) setRead(next);
    });
    return () => {
      isCurrent = false;
    };
  }, [id, again]);
  useIpcEvent(onAgentsChanged, (changed: string | null) => {
    if (changed === null || changed === id) reload();
  });
  // What was read of the agent picked before is not this one's.
  return read.id === id ? { profile: read.profile, error: read.error, reload } : { profile: null, error: '', reload };
}
