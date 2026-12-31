// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tabs of an agent's page, as the desktop's (agent-tabs.ts), and what each is given.

import type { AgentProfile, AgentProfileRow } from '@axiboard/shared/agent-profile';

export type AgentTabKey = 'overview' | 'instructions' | 'memory' | 'skills' | 'actions' | 'trials' | 'sessions' | 'settings';

export type AgentTabProps = {
  profile: AgentProfile;
  /** What the list knows of it (figures, whether it is scheduled); none until the list is read. */
  row: AgentProfileRow | undefined;
  /** Reads the profile again. */
  reload: () => void;
};

export const AGENT_TABS: readonly { key: AgentTabKey; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'instructions', label: 'Instructions' },
  { key: 'memory', label: 'Memory' },
  { key: 'skills', label: 'Skills' },
  { key: 'actions', label: 'Actions' },
  { key: 'trials', label: 'Trials' },
  { key: 'sessions', label: 'Sessions' },
  { key: 'settings', label: 'Settings' },
];

export const agentTabOf = (value: unknown): AgentTabKey => AGENT_TABS.find((tab) => tab.key === value)?.key ?? 'overview';

/** The numbers beside the tabs' names; none or 0 draws nothing. */
export function agentTabFigures(row: AgentProfileRow | undefined): Partial<Record<AgentTabKey, string>> {
  if (!row) return {};
  const { memory, skills, actions, sessions } = row.figures;
  return Object.fromEntries(Object.entries({ memory, skills, actions, sessions }).flatMap(([key, count]) => (count ? [[key, String(count)]] : [])));
}
