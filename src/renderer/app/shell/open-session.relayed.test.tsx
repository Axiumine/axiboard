// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new session that another window asked the main window for: when it does not start, whoever asked is told why
// (`onFailed`), shown or not, with a reason main gave or without one. Its collaborators are doubles; state is the real one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { callsOf } from '../../../../testing/must';

const doubles = vi.hoisted(() => ({
  createTerminalEntry: vi.fn(),
  showSession: vi.fn(),
  setSessionMcpActive: vi.fn(),
  refreshSidebar: vi.fn(),
}));

vi.mock('../../terminal/terminal-manager', () => ({
  createTerminalEntry: doubles.createTerminalEntry,
  destroySession: vi.fn(),
  fitAndScroll: vi.fn(),
  safeFit: vi.fn(),
  showSession: doubles.showSession,
}));
vi.mock('../../views/files/file-panel', () => ({ setSessionMcpActive: doubles.setSessionMcpActive }));
vi.mock('../../views/dialogs/session-launch', () => ({ openRawTerminalSession: vi.fn(), resolveDefaultSessionOptions: vi.fn() }));
vi.mock('../../views/projects/helpers-island', () => ({ projectHelpers: () => ({ injectPendingIntoTree: vi.fn() }) }));
vi.mock('../../views/session-window/session-window', () => ({ endTerminalReplay: vi.fn() }));
vi.mock('./sidebar-controls', () => ({ refreshSidebar: doubles.refreshSidebar }));
vi.mock('./running', () => ({ pollActiveSessions: vi.fn(), updateTerminalHeader: vi.fn() }));
vi.mock('./projects', () => ({ loadProjects: vi.fn() }));
vi.mock('../../views/split/session-split', () => ({ rememberLaunchSpec: vi.fn() }));
vi.mock('../../views/sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: vi.fn(), confirmOnTarget: vi.fn() }));

import { launchNewSession } from './open-session';
import { app, openSessions, pendingSessions, sessionMap } from './state';

const api = { openTerminal: vi.fn() };
const onFailed = vi.fn();

beforeEach(() => {
  for (const fn of [...Object.values(doubles), ...Object.values(api), onFailed]) fn.mockReset();
  doubles.createTerminalEntry.mockReturnValue({ terminal: { write: vi.fn() }, closed: false });
  setApi(api);
  app.cachedProjects = [];
  app.cachedAllProjects = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  openSessions.clear();
  pendingSessions.clear();
  sessionMap().clear();
  dropApi();
});

describe('a new session that does not start', () => {
  it('tells whoever asked for it why, shown or not', async () => {
    api.openTerminal.mockResolvedValue({ ok: false, error: 'no CLI' });
    await expect(launchNewSession({ projectPath: '/p' }, null, { focus: false, onFailed })).resolves.toBeUndefined();
    await expect(launchNewSession({ projectPath: '/p' }, null, { onFailed })).resolves.toBeUndefined();
    expect(callsOf(onFailed)).toEqual([['no CLI'], ['no CLI']]);
  });

  it('says it did not start when main gave no reason, and gives the message of a start that throws', async () => {
    api.openTerminal.mockResolvedValueOnce({ ok: false });
    await launchNewSession({ projectPath: '/p' }, null, { onFailed });
    expect(onFailed).toHaveBeenLastCalledWith('The session did not start.');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    api.openTerminal.mockRejectedValueOnce(new Error('channel closed'));
    await launchNewSession({ projectPath: '/p' }, null, { onFailed });
    expect(onFailed).toHaveBeenLastCalledWith('channel closed');
  });

  it('is asked of nobody when it started, or when nobody asked', async () => {
    api.openTerminal.mockResolvedValueOnce({ ok: true });
    await expect(launchNewSession({ projectPath: '/p' }, null, { focus: false, onFailed })).resolves.toBeTypeOf('string');
    api.openTerminal.mockResolvedValueOnce({ ok: false, error: 'no CLI' });
    await expect(launchNewSession({ projectPath: '/p' })).resolves.toBeUndefined();
    expect(onFailed).not.toHaveBeenCalled();
  });
});
