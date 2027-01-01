// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Made-up agents, and a view of them over a fake computer.
import type { AgentAction, AgentMemory, AgentSkill } from '@axiboard/shared/agent-knowledge';
import type { AgentProfile, AgentProfileRow } from '@axiboard/shared/agent-profile';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import type { Project } from '@axiboard/shared/remote/dto';
import type { ComputerMethod } from '../../../src/link/computer-methods';
import type { ViewTarget } from '../../../src/ui/contract';
import { VIEWS } from '../../../src/views/agents/index';
import { createFakeLink, type FakeLink, type FakeLinkOptions } from '../../support/fake-link';
import type { Rendered } from '../../support/render-view';
import { viewIn } from '../support/pick';
import { renderView } from '../support/screens';

export const agent = (over: Partial<AgentProfile> = {}): AgentProfile => ({
  id: 'a1',
  slug: 'reviewer',
  name: 'Reviewer',
  role: 'Reads the changes',
  instructions: 'Read every change.',
  revision: 3,
  cli: 'claude',
  model: '',
  effort: '',
  claudeConfigDir: '',
  permissions: {},
  toolGroups: null,
  callable: true,
  proposes: true,
  icon: 'search',
  color: 'blue',
  status: 'active',
  sortOrder: 0,
  origin: 'user',
  approved: true,
  catalogId: null,
  firstUsedAt: null,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  ...over,
});

const NO_FIGURES = { memory: 0, proposals: 0, skills: 0, actions: 0, sessions: 0, running: 0, attention: 0 };

export const row = (over: Partial<AgentProfileRow> = {}): AgentProfileRow => {
  const profile: Partial<AgentProfile> & Omit<AgentProfile, 'instructions'> = agent();
  delete profile.instructions;
  return { ...profile, figures: NO_FIGURES, scheduled: false, ...over };
};

export const figures = (over: Partial<AgentProfileRow['figures']>): AgentProfileRow['figures'] => ({ ...NO_FIGURES, ...over });

export const memory = (over: Partial<AgentMemory> = {}): AgentMemory => ({
  id: 'm1',
  profileId: 'a1',
  projectId: null,
  repository: null,
  kind: 'fact',
  text: 'Tests run with four processes',
  state: 'active',
  replaces: null,
  removes: false,
  pinned: false,
  by: 'user',
  sourceSessionId: null,
  evidence: [],
  stale: false,
  staleReason: '',
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  ...over,
});

export const skill = (over: Partial<AgentSkill> = {}): AgentSkill => ({
  id: 'k1',
  profileId: 'a1',
  name: 'release-notes',
  description: 'When a release is made',
  body: 'List the changes.',
  files: [],
  filesHash: '',
  on: true,
  approvedHash: 'h',
  proposal: null,
  used: 0,
  lastUsedAt: null,
  source: '',
  warnings: [],
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  ...over,
});

export const action = (over: Partial<AgentAction> = {}): AgentAction => ({ id: 'x1', profileId: 'a1', name: 'Check it', prompt: 'Check the work', opens: 'ask', shortcut: '', sortOrder: 0, ...over });

export const project = (over: Partial<Project> = {}): Project => ({ id: 'p1', name: 'Fernwood Shop', root: '/work/fernwood', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [], ...over });

/** What the lists of projects and sessions read. */
export const store = (projects: readonly Project[] = [project()], folders: readonly unknown[] = []) => ({
  'get-project-tree': { projects },
  'get-projects': folders,
  'get-session-states': [],
  'get-session-notices': {},
  'get-confirmations': [],
});

/** What the computer answers: its own channels, and the methods a phone has too. */
export type Computer = Partial<Record<ComputerMethod | RemoteMethod, unknown>>;

export function engine(computer: Computer = {}, answers: Record<string, unknown> = {}, options: Omit<FakeLinkOptions, 'computer'> = {}): FakeLink {
  return createFakeLink({ ...store(), 'get-claude-accounts': { accounts: [] }, ...answers }, { ...options, computer });
}

export const open = (id: string, target: ViewTarget, link: FakeLink, focused = true): Promise<Rendered> => renderView(viewIn(VIEWS, id), target, link, { width: 140, height: 50, focused });
