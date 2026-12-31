// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The new row of a session of an agent: whose it is from the first moment, and the name it was started with. The
// collaborators are doubles; state is the real one.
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

import { launchNewSession } from './open-session';
import { app, ELEMENT_IDS, openSessions, pendingSessions, sessionMap } from './state';
import * as sessionLaunch from '../../views/dialogs/session-launch';
import * as sessionWindow from '../../views/session-window/session-window';
import { setReplayHooks } from '../../terminal/replay-hooks';
import { setLaunchDialogs } from './seams';
import { agentsData } from '../../views/agent-profiles/agents-view-state';
import { partly } from '../../../../testing/stand-in';

setLaunchDialogs({ sessionLaunch });
setReplayHooks(sessionWindow);

const api = { openTerminal: vi.fn(), getSessionLaunch: vi.fn(), renameSession: vi.fn() };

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

/** The row a start made. */
async function started(options: Record<string, unknown>) {
  const id = await launchNewSession({ projectPath: '/p' }, options);
  return pendingSessions.get(String(id));
}
const rowOf = async (options: Record<string, unknown>) => {
  await started(options);
  return [...sessionMap().values()].at(-1);
};

describe('the row of a new session', () => {
  beforeEach(() => {
    agentsData.set({ ...agentsData.get(), rows: [partly<ReturnType<typeof agentsData.get>['rows'][number]>({ id: 'a1', name: 'Reviewer' })] });
  });

  test('says the agent it is started with', async () => {
    expect(await rowOf({ agentProfileId: 'a1' })).toMatchObject({ agentId: 'a1', agentName: 'Reviewer' });
    expect(api.renameSession).not.toHaveBeenCalled();
  });

  test('a fork is of the agent of the session it forks, also when the list does not have it', async () => {
    sessionMap().set('old', partly<NonNullable<ReturnType<ReturnType<typeof sessionMap>['get']>>>({ sessionId: 'old', agentId: 'gone', agentName: 'Old reviewer' }));
    expect(await rowOf({ forkFrom: 'old' })).toMatchObject({ agentId: 'gone', agentName: 'Old reviewer' });
  });

  test('a session with no agent says none', async () => {
    expect(await rowOf({ forkFrom: 'unknown' })).not.toHaveProperty('agentId');
  });

  test('a name given at the start is kept, in place of the first message', async () => {
    const row = await rowOf({ sessionName: 'Why was it changed?' });
    expect(row).toMatchObject({ name: 'Why was it changed?' });
    expect(api.renameSession).toHaveBeenCalledWith(row?.sessionId, 'Why was it changed?');
  });
});
