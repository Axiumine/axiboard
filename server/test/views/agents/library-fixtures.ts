// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Made-up ready agents, squads and sessions, and a computer that answers about them.
import type { AgentCatalogList, CatalogAgent } from '@axiboard/shared/agent-catalog';
import type { AgentSessionRow } from '@axiboard/shared/agent-profile';
import type { SquadMemberRow, SquadRow, SquadsState } from '@axiboard/shared/agent-squads';

export const CATALOG: AgentCatalogList = {
  areas: [
    { id: 'finance', name: 'Finance' },
    { id: 'engineering', name: 'Engineering' },
  ],
  agents: [
    { id: 'financial-analyst', name: 'Financial Analyst', role: 'Reads the numbers', area: 'finance', icon: 'list', color: 'green', skills: ['budget'] },
    { id: 'code-reviewer', name: 'Code Reviewer', role: 'Reads a change', area: 'engineering', icon: 'search', color: 'indigo', skills: [] },
  ],
};

export const ready = (over: Partial<CatalogAgent> = {}): CatalogAgent => ({
  id: 'financial-analyst',
  name: 'Financial Analyst',
  role: 'Reads the numbers',
  area: 'finance',
  icon: 'list',
  color: 'green',
  skills: ['budget'],
  instructions: 'Read the numbers first.',
  source: 'https://example.com/agents/analyst',
  license: 'MIT',
  skillDetails: [{ name: 'budget', description: 'Builds a budget', source: '', license: 'GPL-3.0-only', files: [{ path: 'template.csv', size: 1200 }] }],
  ...over,
});

export const member = (over: Partial<SquadMemberRow> = {}): SquadMemberRow => ({ agent: 'financial-analyst', part: '', slug: 'financial-analyst', name: 'Financial Analyst', role: 'Reads the numbers', problem: '', ...over });

export const squad = (over: Partial<SquadRow> = {}): SquadRow => ({
  id: 'interface-squad',
  name: 'Interface squad',
  purpose: 'Builds screens',
  how: '',
  origin: 'default',
  members: [member(), member({ agent: 'a1', slug: 'reviewer', name: 'Reviewer', role: 'Reads the changes', part: 'Reviews' })],
  sessions: 2,
  usedBy: [],
  problem: '',
  ...over,
});

export const squads = (list: SquadRow[] = [squad()], changedDefaults = 0): SquadsState => ({ squads: list, changedDefaults, leadCli: 'claude' });

// Of today: the year of an older one is written too, and the line is then cut.
export const ran = (over: Partial<AgentSessionRow> = {}): AgentSessionRow => ({ sessionId: 's1', title: 'Look at the diff', cli: 'claude', model: '', revision: 1, how: 'started', fromSessionId: null, projectId: 'p1', startedAt: new Date().toISOString(), running: false, attention: false, ...over });
