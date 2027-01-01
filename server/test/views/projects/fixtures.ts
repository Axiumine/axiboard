// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A made-up project with folders and tracks, and what the computer answers of it, for the tests of its header and
// settings.
import type { Project } from '@axiboard/shared/remote/dto';
import type { Answers } from '../../support/fake-link';

export const PROJECT: Project = {
  id: 'p1',
  name: 'Web',
  root: '/r/web',
  slug: 'web',
  status: 'active',
  snoozedUntil: null,
  defaultCwd: null,
  folders: [
    { path: '/code/app', mode: 'in-place' },
    { path: '/code/wt', mode: 'worktree', branch: 'feat', sourcePath: '/code/api' },
  ],
  tracks: [
    { id: 't1', name: 'Core', status: 'active', cwd: null, cli: 'claude', sessions: [] },
    { id: 't2', name: 'Old', status: 'done', cwd: '/code/app', cli: 'gone', sessions: [] },
    { id: 't3', name: 'Free', status: 'active', cwd: null, cli: null, sessions: [] },
  ],
  schedules: [],
  sessions: [],
};

export const SETTINGS = { index: true, cost: true, output: true, view: true, review: true, memory: false };

/** What the computer says of the project; `changes` are laid over the project itself. */
export function answers(changes: Partial<Project> = {}, more: Answers = {}): Answers {
  return {
    'get-project-tree': { projects: [{ ...PROJECT, ...changes }] },
    'get-projects': [],
    'get-session-states': [],
    'get-session-notices': {},
    'get-project-git-status': { byPath: { '/code/app': { git: true, branch: 'main', dirty: true } } },
    'get-claude-accounts': {
      accounts: [
        { id: 'w', label: 'Work', dir: '/w', signedIn: true },
        { id: 'h', label: 'Home', dir: '/h', signedIn: false },
      ],
      current: 'w',
      pending: false,
      lastUsed: 'w',
    },
    'get-harnesses': [{ id: 'claude', label: 'Claude Code', enabled: true }],
    'get-agent-profiles': [
      { id: 'a1', name: 'Reviewer', status: 'active', approved: true },
      { id: 'a2', name: 'Draft', status: 'active', approved: false },
    ],
    'get-agent-defaults': { project: null, tracks: {} },
    'set-agent-default': {},
    'get-activity-settings': SETTINGS,
    'save-activity-setting': SETTINGS,
    'get-project-data': { bytes: 2048, old: null },
    'update-project': { ok: true },
    ...more,
  };
}
