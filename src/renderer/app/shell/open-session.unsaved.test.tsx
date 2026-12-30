// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that starts takes the place of what is on screen, unless who asked says not to: an Overview that was composed and
// not saved is asked about first. The collaborators are doubles; state is the real one.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { dropApi, setApi } from '../../../../testing/apptest-window';

const doubles = vi.hoisted(() => ({
  createTerminalEntry: vi.fn(),
  showSession: vi.fn(),
  setSessionMcpActive: vi.fn(),
  refreshSidebar: vi.fn(),
  isOverviewUnsaved: vi.fn<() => boolean>(),
  leaveOverview: vi.fn<() => Promise<boolean>>(),
}));

vi.mock('../../terminal/terminal-manager', () => ({
  createTerminalEntry: doubles.createTerminalEntry,
  destroySession: vi.fn(),
  fitAndScroll: vi.fn(),
  safeFit: vi.fn(),
  showSession: doubles.showSession,
}));
vi.mock('../../views/files/file-panel', () => ({ setSessionMcpActive: doubles.setSessionMcpActive }));
vi.mock('../../views/dialogs/session-launch', () => ({ openRawTerminalSession: vi.fn(), resolveDefaultSessionOptions: vi.fn(() => Promise.resolve({})) }));
vi.mock('../../views/overview/edit/leave', () => ({ isOverviewUnsaved: doubles.isOverviewUnsaved, leaveOverview: doubles.leaveOverview }));
vi.mock('../../views/projects/helpers-island', () => ({ projectHelpers: () => ({ injectPendingIntoTree: vi.fn() }) }));
vi.mock('../../views/session-window/session-window', () => ({ endTerminalReplay: vi.fn() }));
vi.mock('./sidebar-controls', () => ({ refreshSidebar: doubles.refreshSidebar }));
vi.mock('./running', () => ({ pollActiveSessions: vi.fn(), updateTerminalHeader: vi.fn() }));
vi.mock('./projects', () => ({ loadProjects: vi.fn() }));
vi.mock('../../views/split/launch-specs', () => ({ rememberLaunchSpec: vi.fn(), readLaunchSpecs: () => ({}) }));
vi.mock('../../views/sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: vi.fn(), confirmOnTarget: vi.fn() }));

import { launchNewSession, openSession } from './open-session';
import { app, ELEMENT_IDS, openSessions, pendingSessions, sessionMap } from './state';
import * as sessionLaunch from '../../views/dialogs/session-launch';
import * as sessionWindow from '../../views/session-window/session-window';
import { setReplayHooks } from '../../terminal/replay-hooks';
import { setLaunchDialogs } from './seams';

setLaunchDialogs({ sessionLaunch });
setReplayHooks(sessionWindow);

const api = { openTerminal: vi.fn(), getSessionLaunch: vi.fn() };

beforeEach(() => {
  for (const fn of [...Object.values(doubles), ...Object.values(api)]) fn.mockReset();
  api.openTerminal.mockResolvedValue({ ok: true });
  doubles.createTerminalEntry.mockReturnValue({ terminal: { write: vi.fn() }, closed: false });
  setApi(api);
  for (const id of Object.values(ELEMENT_IDS)) document.body.append(Object.assign(document.createElement('div'), { id }));
  app.cachedProjects = [];
  app.cachedAllProjects = [];
});

afterEach(() => {
  document.body.replaceChildren();
  openSessions.clear();
  pendingSessions.clear();
  sessionMap().clear();
  dropApi();
});

describe('a new session', () => {
  test.each<[string, { isUnsaved: boolean; focus: boolean; isLeft: boolean }, { asked: number; started: number }]>([
    ['with nothing unsaved, it starts at once', { isUnsaved: false, focus: true, isLeft: false }, { asked: 0, started: 1 }],
    ['behind what is on screen, it starts at once', { isUnsaved: true, focus: false, isLeft: false }, { asked: 0, started: 1 }],
    ['the Overview was saved or given up, it starts', { isUnsaved: true, focus: true, isLeft: true }, { asked: 1, started: 1 }],
    ['the user stays, nothing starts', { isUnsaved: true, focus: true, isLeft: false }, { asked: 1, started: 0 }],
  ])('%s', async (_name, { isUnsaved, focus, isLeft }, { asked, started }) => {
    doubles.isOverviewUnsaved.mockReturnValue(isUnsaved);
    doubles.leaveOverview.mockResolvedValue(isLeft);
    const id = await launchNewSession({ projectPath: '/p' }, null, { focus });
    expect(doubles.leaveOverview).toHaveBeenCalledTimes(asked);
    expect(api.openTerminal).toHaveBeenCalledTimes(started);
    expect(pendingSessions.size).toBe(started);
    expect(typeof id).toBe(started ? 'string' : 'undefined');
    expect(doubles.showSession).toHaveBeenCalledTimes(started && focus ? 1 : 0);
  });
});

test.each([
  [undefined, 1],
  [{}, 1],
  [{ isShown: true }, 1],
  [{ isShown: false }, 0],
])('a session that is resumed (%o) comes on screen %i times', async (how, shown) => {
  await openSession({ sessionId: 's1', projectPath: '/p', messageCount: 3 }, null, how);
  expect(api.openTerminal).toHaveBeenCalledTimes(1);
  expect(doubles.showSession).toHaveBeenCalledTimes(shown);
});
