// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A made-up computer for the tests of the lists of sessions, its sessions dated from now.
import type { Project, Session } from '@axiboard/shared/remote/dto';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import type { Rendered } from '../../support/render-view';

const NOW = Date.now();
export const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();
export const DAYS = 24 * 60;

export const session = (sessionId: string, name: string, more: Partial<Session> = {}): Session => ({ sessionId, name, projectPath: '/code/web', modified: ago(5), ...more });

export const SESSIONS: readonly Session[] = [
  session('a', 'Alpha', { projectId: 'p1', modified: ago(5) }),
  session('t', 'Shell', { type: 'terminal', projectPath: '/code/api', modified: ago(10) }),
  session('g', 'Gamma', { projectPath: '/code/api', modified: ago(30), slug: 'gamma' }),
  session('g2', 'Gamma before', { projectPath: '/code/api', modified: ago(40), slug: 'gamma' }),
  session('b', 'Beta', { projectId: 'p1', modified: ago(60) }),
  session('z', 'Zed', { projectPath: '/code/api', modified: ago(20 * DAYS) }),
];

export const PROJECT: Project = { id: 'p1', name: 'Web', root: '/code/web', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [{ id: 't1', name: 'API', status: 'active', cwd: null, cli: null, sessions: [] }], schedules: [], sessions: [] };

export function listEngine(sessions: readonly Session[] = SESSIONS, answers: Record<string, unknown> = {}): FakeLink {
  const link = createFakeLink(
    {
      'get-project-tree': { projects: [PROJECT] },
      'get-projects': (archived: unknown) => [{ folder: 'f', projectPath: '/code/web', sessions: sessions.filter((one) => archived === true || !one.archived) }],
      'get-session-states': [{ sessionId: 'a', busy: true }],
      'get-session-notices': { ready: [], attention: [] },
      'get-confirmations': [],
      'get-sessions-later': { isOn: true, bySession: {} },
      'get-session-pull-requests': { bySession: {} },
      'list-pending-diffs': [],
      'get-changed-sessions': [],
      'get-file-conflicts': {},
      'get-process-usage': { owners: [] },
      'get-global-settings': { values: { visibleSessionCount: 5, sessionMaxAgeDays: 3 }, options: {} },
      'get-folder-git-status': { git: true, branch: 'main' },
      'get-session-previews': {},
      search: [],
      'search-sessions': [],
      'get-harnesses': [{ id: 'codex', label: 'Codex', enabled: true }],
      'launch-session': { sessionId: 'a' },
      'toggle-star': null,
      'stop-session': null,
      'archive-session': null,
      'set-pinned-order': null,
      'list-folders': { path: '/code', parent: null, folders: [] },
      ...answers,
    },
    { computer: { 'get-handoffs': {}, 'get-squad-story': { file: '/code/story.md' }, 'add-project': { ok: true }, 'remove-project': null } },
  );
  return link;
}

/** The ids the dialog on screen offers. */
export function choicesOf(screen: Rendered): string[] {
  const [asked] = screen.hosts.dialogs.asked.get();
  return asked?.kind === 'pick' ? asked.choices.map((choice) => choice.id) : [];
}
