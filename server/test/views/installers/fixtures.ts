// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The installers and sessions the tests of these views start from.
import type { Folder, Session } from '@axiboard/shared/remote/dto';
import type { DeviceInstaller, DeviceInstallers } from '@axiboard/shared/remote/dto-installers';
import type { SessionRow } from '../../../src/views/installers/session';

export const ALPHA: DeviceInstaller = { id: 'a', url: 'https://example.org/a', name: 'Alpha', owner: 'ann', description: 'Does things.', category: 'Tools', origin: 'default' };
export const BETA: DeviceInstaller = { id: 'b', url: 'https://example.org/b', name: 'Beta', owner: 'bob', description: 'Does others.', category: 'Agents', origin: 'own' };

export const DATA: DeviceInstallers = { installers: [ALPHA, BETA], runs: {}, settings: { confirm: true, scope: 'user', engine: 'session', timeoutMin: 15 }, changedDefaults: 1, clis: ['claude'] };

const session = (over: Partial<Session> & Pick<Session, 'sessionId'>): Session => ({ projectPath: '/srv/demo/app', projectId: 'p1', name: over.sessionId, ...over });

export const FOLDERS: Folder[] = [
  { folder: 'app', projectPath: '/srv/demo/app', sessions: [session({ sessionId: 'idle' }), session({ sessionId: 'live', runtime: 'codex' }), session({ sessionId: 'shell', type: 'terminal' }), session({ sessionId: 'old', archived: 1 })] },
  { folder: 'other', projectPath: '/srv/demo/other', sessions: [session({ sessionId: 'far', projectId: null })] },
];

export const STATES = [
  { sessionId: 'live', busy: false, attention: false, exited: false, starting: false },
  { sessionId: 'shell', busy: false, attention: false, exited: false, starting: false },
];

export const SESSION_ANSWERS = { 'get-projects': FOLDERS, 'get-session-states': STATES } as const;

export const row = (over: Partial<SessionRow> = {}): SessionRow => ({ sessionId: 'live', projectId: 'p1', title: 'live', folder: 'demo/app', cli: 'claude', label: 'Claude', isTerminal: false, state: 'running', isRunning: true, ...over });
