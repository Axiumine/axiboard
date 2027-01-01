// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Made-up projects and sessions for `npm run demo`, on a fake link.
import { createFakeLink, type FakeLink } from './fake-link';

/** One time for all: the side bar puts the newest first, and a millisecond between two would change their order. */
const NOW = new Date().toISOString();

const session = (sessionId: string, name: string, { projectId, root, runtime = 'claude' }: { projectId: string; root: string; runtime?: string }) => ({ sessionId, name, projectId, projectPath: root, runtime, modified: NOW });

const HARBOR = { projectId: 'harbor', root: '/work/harbor-app' };
const NOTES = { projectId: 'notes', root: '/work/field-notes' };

const PROJECTS = [
  { id: 'harbor', name: 'harbor-app', root: '/work/harbor-app', status: 'active', starred: true, folders: [], tracks: [], schedules: [], sessions: [] },
  { id: 'notes', name: 'field-notes', root: '/work/field-notes', status: 'active', folders: [], tracks: [], schedules: [], sessions: [] },
];

const FOLDERS = [
  { folder: '-work-harbor-app', projectPath: '/work/harbor-app', sessions: [session('s1', 'Add the tide table', HARBOR), session('s2', 'Fix the map zoom', { ...HARBOR, runtime: 'codex' })] },
  { folder: '-work-field-notes', projectPath: '/work/field-notes', sessions: [session('s3', 'Export to Markdown', { ...NOTES, runtime: 'opencode' })] },
];

const GREETING = '\x1b[1;34mAxiboard demo terminal\x1b[0m\r\nNo engine: what you type comes back.\r\n$ ';

/** A fake link whose terminals answer: a greeting at first, then an echo of the keys. */
export function createDemoLink(): FakeLink {
  const link = createFakeLink({
    'get-project-tree': { projects: PROJECTS },
    'get-projects': FOLDERS,
    'get-session-states': [
      { sessionId: 's1', busy: true },
      { sessionId: 's2', attention: true },
    ],
    'get-session-notices': { ready: [], attention: [] },
    'get-confirmations': [],
    'get-global-settings': { values: {}, options: { terminalEngine: { engine: 'hc' } } },
    'get-active-sessions': ['s1', 's2'],
    'set-viewing': true,
    'fit-terminal': (_id: unknown, cols: unknown, rows: unknown) => ({ cols, rows }),
    'attach-terminal': (id: unknown) => {
      link.emit('terminal-reset', id, GREETING, 0, null);
      return { seq: 0 };
    },
    'terminal-input': (id: unknown, data: unknown) => link.emit('terminal-data', id, data === '\r' ? '\r\n$ ' : data, 0),
    'unfit-terminal': null,
    'detach-terminal': true,
  });
  return link;
}
