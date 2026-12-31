// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tabs of an agent's page. The page draws what is registered here, in the order of `order`: a new tab (its memory,
// its skills) registers itself and nothing else changes.
import type { ReactElement } from 'react';
import type { AgentProfile, AgentProfileRow } from '../../../../shared/src/agent-profile';
import { ObservableValue } from '../../state/observable';

export interface AgentTabProps {
  profile: AgentProfile;
  /** What the list knows of it (figures, whether it is scheduled); none until the list is read. */
  row: AgentProfileRow | undefined;
  /** Reads the profile again. */
  reload: () => void;
}

export interface AgentTab {
  id: string;
  label: string;
  /** Overview 10, Instructions 20, Sessions 60, Settings 70. */
  order: number;
  /** The number beside the label; none or 0 draws nothing. */
  figure?: (row: AgentProfileRow) => number;
  View: (props: Readonly<AgentTabProps>) => ReactElement;
}

export const agentTabs = new ObservableValue<readonly AgentTab[]>([]);

/** Adds a tab, or replaces the one with the same id. Returns what takes it away. */
export function registerAgentTab(tab: AgentTab): () => void {
  agentTabs.set([...agentTabs.get().filter((other) => other.id !== tab.id), tab].sort((a, b) => a.order - b.order));
  return () => {
    agentTabs.set(agentTabs.get().filter((other) => other !== tab));
  };
}
