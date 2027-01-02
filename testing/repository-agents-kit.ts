// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For the tests of the agents and squads in a repository (src/renderer/views/agent-profiles/Repository*): a repository
// with one agent, what a look at it shows and what a write of it would change, as main answers them.
import type { RepositoryAgents, RepositoryItem, RepositoryLook, RepositoryLookItem, RepositoryWritePreview } from '../src/common/ipc/agents-repository-api';

export const repositoryItem = (over: Partial<RepositoryItem> = {}): RepositoryItem => ({ what: 'agent', id: 'reviewer', name: 'Reviewer', state: 'new', reason: '', here: null, ...over });

export const repositoryOf = (over: Partial<RepositoryAgents> = {}): RepositoryAgents => ({
  repository: 'example.com/fernwood/shop',
  name: 'shop',
  folder: '/work/shop',
  branch: 'main',
  projectIds: ['p1'],
  items: [repositoryItem()],
  problem: '',
  ...over,
});

export const lookItem = (over: Partial<RepositoryLookItem> = {}): RepositoryLookItem => ({
  what: 'agent',
  id: 'reviewer',
  name: 'Reviewer',
  status: 'new',
  files: [{ path: 'INSTRUCTIONS.md', text: 'Read it twice.' }],
  before: [],
  warnings: [],
  notes: [],
  ...over,
});

export const lookOf = (over: Partial<RepositoryLook> = {}): RepositoryLook => ({ token: 'look-1', folder: '/work/shop', branch: 'main', items: [lookItem()], ...over });

export const writeOf = (over: Partial<RepositoryWritePreview> = {}): RepositoryWritePreview => ({
  token: 'write-1',
  folder: '/work/shop',
  branch: 'main',
  files: [{ path: '.axiboard-team/agents/reviewer/INSTRUCTIONS.md', text: 'Read it twice.', before: null }],
  removed: [],
  stops: [],
  warnings: [],
  notes: [],
  ...over,
});
