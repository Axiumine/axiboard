// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents and the squads that the repositories of the projects share, as main last read them. A read looks at the
// disk: it is asked for only where they are shown.
import { useEffect } from 'react';
import type { RepositoryAgents } from '../../../common/ipc/agents-repository-api';
import { textIn } from '../../../common/unknown-values';
import { ObservableValue } from '../../state/observable';
import { useValue } from '../../state/useStore';
import { agentsData } from './agents-view-state';
import { squadsData } from './squads-store';

interface RepositoriesData {
  /** null until they are read. */
  list: readonly RepositoryAgents[] | null;
  error: string;
}

export const repositoriesData = new ObservableValue<RepositoriesData>({ list: null, error: '' });

/** The reads so far: an older one that answers late says nothing. */
let reads = 0;

export async function loadRepositories(): Promise<void> {
  reads += 1;
  const mine = reads;
  const tell = (data: Partial<RepositoriesData>): void => {
    if (mine === reads) repositoriesData.set({ list: repositoriesData.get().list, error: '', ...data });
  };
  try {
    const answer = await window.api.getRepositoryAgents();
    tell('error' in answer ? answer : { list: answer });
  } catch (error) {
    tell({ error: textIn(error) });
  }
}

/**
 * Reads them once `isSeen`, and from then on at every change of an agent or of a squad. It follows the two lists, which
 * the page that shows these keeps read.
 */
export function useRepositoriesSync(isSeen: boolean): void {
  const { status, rows } = useValue(agentsData);
  const squads = useValue(squadsData);
  const isReady = isSeen && status !== 'loading' && (squads.state !== null || squads.error !== '');
  useEffect(() => {
    if (isReady) void loadRepositories();
  }, [isReady, rows, squads]);
}
