// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For the tests of a session that starts (src/renderer/app/shell/open-session*.test.tsx): the collaborators are doubles,
// state is the real one. Import it before what it doubles.
import { vi } from 'vitest';
import { dropApi, setApi } from './apptest-window';

const doubles = vi.hoisted(() => ({
  createTerminalEntry: vi.fn(),
  showSession: vi.fn(),
  setSessionMcpActive: vi.fn(),
  refreshSidebar: vi.fn(),
  isOverviewUnsaved: vi.fn<() => boolean>(),
  leaveOverview: vi.fn<() => Promise<boolean>>(),
}));

vi.mock('../src/renderer/terminal/terminal-manager', () => ({
  createTerminalEntry: doubles.createTerminalEntry,
  destroySession: vi.fn(),
  fitAndScroll: vi.fn(),
  safeFit: vi.fn(),
  showSession: doubles.showSession,
}));
vi.mock('../src/renderer/views/files/file-panel', () => ({ setSessionMcpActive: doubles.setSessionMcpActive }));
vi.mock('../src/renderer/views/dialogs/session-launch', () => ({ openRawTerminalSession: vi.fn(), resolveDefaultSessionOptions: vi.fn(() => Promise.resolve({})) }));
vi.mock('../src/renderer/views/overview/edit/leave', () => ({ isOverviewUnsaved: doubles.isOverviewUnsaved, leaveOverview: doubles.leaveOverview }));
vi.mock('../src/renderer/views/projects/helpers-island', () => ({ projectHelpers: () => ({ injectPendingIntoTree: vi.fn() }) }));
vi.mock('../src/renderer/views/session-window/session-window', () => ({ endTerminalReplay: vi.fn() }));
vi.mock('../src/renderer/app/shell/sidebar-controls', () => ({ refreshSidebar: doubles.refreshSidebar }));
vi.mock('../src/renderer/app/shell/running', () => ({ pollActiveSessions: vi.fn(), updateTerminalHeader: vi.fn() }));
vi.mock('../src/renderer/app/shell/projects', () => ({ loadProjects: vi.fn() }));
vi.mock('../src/renderer/views/split/launch-specs', () => ({ rememberLaunchSpec: vi.fn(), readLaunchSpecs: () => ({}) }));
vi.mock('../src/renderer/views/sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));
vi.mock('../src/renderer/ui/overlay-target', () => ({ alertOnTarget: vi.fn(), confirmOnTarget: vi.fn() }));

import { app, ELEMENT_IDS, openSessions, pendingSessions, sessionMap } from '../src/renderer/app/shell/state';
import * as sessionLaunch from '../src/renderer/views/dialogs/session-launch';
import * as sessionWindow from '../src/renderer/views/session-window/session-window';
import { setReplayHooks } from '../src/renderer/terminal/replay-hooks';
import { setLaunchDialogs } from '../src/renderer/app/shell/seams';

setLaunchDialogs({ sessionLaunch });
setReplayHooks(sessionWindow);

export const sessionDoubles = doubles;
export const sessionApi = { openTerminal: vi.fn(), getSessionLaunch: vi.fn(), renameSession: vi.fn() };

/** Before each test: the doubles as new, the page's elements and no project. */
export function prepareSessionStart(): void {
  for (const fn of [...Object.values(doubles), ...Object.values(sessionApi)]) fn.mockReset();
  sessionApi.openTerminal.mockResolvedValue({ ok: true });
  doubles.createTerminalEntry.mockReturnValue({ terminal: { write: vi.fn() }, closed: false });
  setApi(sessionApi);
  for (const id of Object.values(ELEMENT_IDS)) document.body.append(Object.assign(document.createElement('div'), { id }));
  app.cachedProjects = [];
  app.cachedAllProjects = [];
}

export function endSessionStart(): void {
  document.body.replaceChildren();
  openSessions.clear();
  pendingSessions.clear();
  sessionMap().clear();
  dropApi();
}
