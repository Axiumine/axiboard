// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For the tests of the Agents section (src/renderer/views/agent-profiles): a made-up window.api whose events the test
// sends, and the rows main would answer with.
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { callable } from './must';
import type { AgentCatalogList, CatalogAgent, CatalogAgentRow } from '../shared/src/agent-catalog';
import type { AgentProfile, AgentProfileRow, AgentSessionRow } from '../shared/src/agent-profile';
import type { SquadMemberRow, SquadRow } from '../shared/src/agent-squads';

export type Fake = Mock<(...args: unknown[]) => unknown>;

const DEFAULTS: Record<string, unknown> = {
  getAgentProfiles: [],
  getAgentProfile: null,
  getAgentCatalog: { areas: [], agents: [] },
  getAgentSquads: { squads: [], changedDefaults: 0, leadCli: 'claude' },
  getChangedAgents: [],
  getAgentSessions: { rows: [], total: 0 },
  getAgentTemplates: [],
  getAgentMemory: { entries: [], used: 0, budget: 100 },
  getAgentSkills: [],
  getAgentActions: [],
  getAgentTrials: { cases: [], proposal: null, run: null, calibration: null, busyWith: null },
  getAgentResults: [],
  getAgentContext: { text: '' },
  getAgentDefaults: { project: null, tracks: {} },
  getAgentLandingSettings: { roles: {} },
  getAgentRevisions: [],
  getAgentToolSets: [],
  getCodexModels: [],
  getClaudeAccounts: { accounts: [] },
  checkAgentStart: { ok: true, problems: [], notes: [], billing: 'subscription' },
  getFolderGitStatus: null,
};

export interface FakeApi {
  /** Every method of window.api a test reaches, made on first use. */
  api: Record<string, Fake>;
  /** Sends an event of main to who listens. */
  emit: (name: string, ...args: unknown[]) => void;
  listeners: (name: string) => number;
}

/** Puts a made-up window.api on the page. A method answers as DEFAULTS says, else with nothing. */
export function fakeApi(): FakeApi {
  const made: Record<string, Fake> = {};
  const heard = new Map<string, Set<(...args: unknown[]) => void>>();
  const listenersOf = (name: string): Set<(...args: unknown[]) => void> => {
    const set = heard.get(name) ?? new Set();
    heard.set(name, set);
    return set;
  };
  const method = (name: string): Fake => {
    if (/^on[A-Z]/.test(name)) {
      return vi.fn((callback: unknown) => {
        const listener = callable(callback);
        listenersOf(name).add(listener);
        return () => listenersOf(name).delete(listener);
      });
    }
    return vi.fn(() => Promise.resolve(structuredClone(DEFAULTS[name])));
  };
  const api = new Proxy(made, {
    get: (target, name: string) => (target[name] ??= method(name)),
  });
  Object.assign(window, { api });
  return {
    api,
    emit: (name, ...args) => {
      for (const listener of listenersOf(name)) listener(...args);
    },
    listeners: (name) => listenersOf(name).size,
  };
}

export const agent = (over: Partial<AgentProfile> = {}): AgentProfile => ({
  id: 'a1',
  slug: 'reviewer',
  name: 'Reviewer',
  role: 'Reads changes',
  instructions: 'Be careful.',
  revision: 3,
  cli: 'claude',
  model: 'opus',
  effort: '',
  claudeConfigDir: '',
  permissions: {},
  toolGroups: null,
  callable: false,
  proposes: true,
  icon: 'search',
  color: 'green',
  status: 'active',
  sortOrder: 0,
  origin: 'user',
  approved: true,
  catalogId: null,
  firstUsedAt: '2026-01-01T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  ...over,
});

type RowOver = Partial<Omit<AgentProfileRow, 'figures'>> & { figures?: Partial<AgentProfileRow['figures']> };

export const agentRow = ({ figures = {}, ...over }: RowOver = {}): AgentProfileRow => {
  const rest: Omit<AgentProfile, 'instructions'> & { instructions?: string } = agent();
  delete rest.instructions;
  return { ...rest, scheduled: false, ...over, figures: { memory: 0, proposals: 0, skills: 0, actions: 0, sessions: 0, running: 0, attention: 0, ...figures } };
};

export const agentSession = (over: Partial<AgentSessionRow> = {}): AgentSessionRow => ({
  sessionId: 's1',
  title: 'Look at the login',
  cli: 'claude',
  model: 'opus',
  revision: 3,
  how: 'started',
  fromSessionId: null,
  projectId: 'p1',
  startedAt: '2026-01-01T00:00:00.000Z',
  running: false,
  attention: false,
  ...over,
});

export const project = (id: string, name: string, over: Record<string, unknown> = {}) => ({ id, name, root: `/work/${id}`, sessions: [], ...over });

export const catalogRow = (over: Partial<CatalogAgentRow> = {}): CatalogAgentRow => ({ id: 'financial-analyst', name: 'Financial Analyst', role: 'Reads the accounts', area: 'finance', icon: 'list', color: 'green', skills: [], ...over });

/** Two areas with one ready agent each. */
export const catalogList = (): AgentCatalogList => ({
  areas: [
    { id: 'finance', name: 'Finance' },
    { id: 'engineering', name: 'Engineering' },
  ],
  agents: [catalogRow(), catalogRow({ id: 'api-tester', name: 'API Tester', role: 'Tries every route', area: 'engineering' })],
});

export const catalogAgent = (over: Partial<CatalogAgent> = {}): CatalogAgent => ({
  ...catalogRow(),
  instructions: 'Check the figures twice.',
  skillDetails: [],
  source: 'https://example.com/fernwood/agents/financial-analyst.md',
  license: 'MIT',
  ...over,
});

export const squadMember = (slug: string, name: string, over: Partial<SquadMemberRow> = {}): SquadMemberRow => ({ agent: slug, part: '', slug, name, role: `What ${name} does`, problem: '', ...over });

/** A squad of the app, of two agents of catalogList(). */
export const squadRow = (over: Partial<SquadRow> = {}): SquadRow => ({
  id: 'figures-squad',
  name: 'Figures squad',
  purpose: 'Checks the figures',
  how: 'One, then the other.',
  origin: 'default',
  members: [squadMember('financial-analyst', 'Financial Analyst', { part: 'Reads them' }), squadMember('api-tester', 'API Tester')],
  sessions: 2,
  usedBy: [],
  problem: '',
  ...over,
});
