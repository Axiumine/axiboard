// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the buttons of the Sessions list do: archive, hide a worktree, pin, stop or dismiss.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { SidebarFolder, SidebarSession } from '../types';

const env = vi.hoisted(() => ({
  cachedAllProjects: [] as SidebarFolder[],
  cachedProjects: [] as SidebarFolder[],
  activePtyIds: new Set<string>(),
  sessionMap: new Map<string, SidebarSession>(),
  forgetTerminalHistory: vi.fn(),
  pollActiveSessions: vi.fn(),
  loadProjects: vi.fn(),
  refreshSidebar: vi.fn(),
  dismissSession: vi.fn(),
  confirmAndStopSession: vi.fn(),
  isDismissibleSession: undefined as undefined | ((id: string) => boolean),
}));
const confirmOnTarget = vi.hoisted(() => vi.fn<(message?: string) => boolean>(() => true));
const toggleSessionArchive = vi.hoisted(() => vi.fn(async () => {}));

vi.mock('./env', () => ({ env }));
vi.mock('../../../ui/overlay-target', () => ({ confirmOnTarget }));
vi.mock('../../../ui/utils', () => ({ shortProjectPath: (path: string) => `short/${path.split('/').pop() ?? ''}` }));
vi.mock('../../projects/archive-session', () => ({ toggleSessionArchive }));

import { archiveFolderSessions, archiveGroupSessions, archiveOlderSessions, folderOfSession, hideWorktree, stopOrDismiss, toggleArchive, toggleSessionStar } from './actions';
import { callsOf } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

const session = (sessionId: string, extra: Partial<SidebarSession> = {}): SidebarSession => ({ sessionId, ...extra });
const folder = (projectPath: string, sessions: SidebarSession[]): SidebarFolder => ({ projectPath, sessions });

const api = {
  stopSession: vi.fn(async () => {}),
  archiveSession: vi.fn(async () => {}),
  removeProject: vi.fn(async () => {}),
  toggleStar: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  env.cachedAllProjects = [];
  env.cachedProjects = [];
  env.activePtyIds = new Set();
  env.sessionMap = new Map();
  env.isDismissibleSession = undefined;
  confirmOnTarget.mockReturnValue(true);
  window.api = unchecked<typeof window.api>(api);
});

describe('archiveFolderSessions', () => {
  test('archives the sessions it is given, stopping a running one first', async () => {
    const running = session('r');
    const idle = session('i');
    env.activePtyIds.add('r');
    await expect(archiveFolderSessions('/work/demo', [running, idle, session('done', { archived: 1 })])).resolves.toBe(true);
    expect(confirmOnTarget).toHaveBeenCalledWith('Archive all 2 sessions in short/demo?');
    expect(api.stopSession).toHaveBeenCalledTimes(1);
    expect(api.stopSession).toHaveBeenCalledWith('r');
    expect(api.archiveSession.mock.calls).toEqual([
      ['r', 1],
      ['i', 1],
    ]);
    expect(callsOf(env.forgetTerminalHistory)).toEqual([['r'], ['i']]);
    expect(running.archived).toBe(1);
    expect(idle.archived).toBe(1);
    expect(env.pollActiveSessions).toHaveBeenCalledOnce();
    expect(env.loadProjects).toHaveBeenCalledOnce();
  });

  test('without sessions it goes through the sessions of the folder, in either cache, and says "session" for one', async () => {
    const only = session('only');
    env.cachedAllProjects = [folder('/work/other', [session('x')])];
    env.cachedProjects = [folder('/work/demo', [only])];
    await expect(archiveFolderSessions('/work/demo')).resolves.toBe(true);
    expect(confirmOnTarget).toHaveBeenCalledWith('Archive all 1 session in short/demo?');
    expect(only.archived).toBe(1);
  });

  test('a folder that is not known has nothing to archive', async () => {
    await expect(archiveFolderSessions('/work/none')).resolves.toBe(false);
    expect(confirmOnTarget).not.toHaveBeenCalled();
  });

  test('every session archived already means false, without asking', async () => {
    await expect(archiveFolderSessions('/work/demo', [session('a', { archived: 1 })])).resolves.toBe(false);
    expect(confirmOnTarget).not.toHaveBeenCalled();
  });

  test('a folder with sessions that is empty of them counts as nothing to do', async () => {
    env.cachedProjects = [folder('/work/demo', [])];
    await expect(archiveFolderSessions('/work/demo', null)).resolves.toBe(false);
  });

  test('the answer no leaves everything as it is', async () => {
    confirmOnTarget.mockReturnValue(false);
    const s = session('a');
    await expect(archiveFolderSessions('/work/demo', [s])).resolves.toBe(false);
    expect(api.archiveSession).not.toHaveBeenCalled();
    expect(s.archived).toBeUndefined();
  });
});

describe('hideWorktree', () => {
  test('removes the folder from the lists after a confirmation naming it', async () => {
    await expect(hideWorktree('/repo/.claude/worktrees/feat')).resolves.toBe(true);
    expect(confirmOnTarget).toHaveBeenCalledWith('Hide worktree "feat"?\n\nSession files are not deleted.');
    expect(api.removeProject).toHaveBeenCalledWith('/repo/.claude/worktrees/feat');
    expect(env.loadProjects).toHaveBeenCalledOnce();
  });

  test('the answer no keeps it', async () => {
    confirmOnTarget.mockReturnValue(false);
    await expect(hideWorktree('/repo/.claude/worktrees/feat')).resolves.toBe(false);
    expect(api.removeProject).not.toHaveBeenCalled();
    expect(env.loadProjects).not.toHaveBeenCalled();
  });
});

describe('archiveGroupSessions', () => {
  test('archives each known session not archived yet, a running one stopped first', async () => {
    const a = session('a');
    const b = session('b');
    env.sessionMap = new Map([
      ['a', a],
      ['b', b],
      ['c', session('c', { archived: 1 })],
    ]);
    env.activePtyIds.add('b');
    await archiveGroupSessions(['missing', 'a', 'b', 'c']);
    expect(api.stopSession.mock.calls).toEqual([['b']]);
    expect(api.archiveSession.mock.calls).toEqual([
      ['a', 1],
      ['b', 1],
    ]);
    expect(callsOf(env.forgetTerminalHistory)).toEqual([['a'], ['b']]);
    expect([a.archived, b.archived]).toEqual([1, 1]);
    expect(env.pollActiveSessions).toHaveBeenCalledOnce();
    expect(env.loadProjects).toHaveBeenCalledOnce();
  });
});

describe('archiveOlderSessions', () => {
  test('after a confirmation archives the older sessions, a running one stopped first', async () => {
    const a = session('a');
    const b = session('b');
    env.sessionMap = new Map([
      ['a', a],
      ['b', b],
      ['c', session('c', { archived: 1 })],
    ]);
    env.activePtyIds.add('a');
    await archiveOlderSessions(['a', 'b', 'c', 'missing']);
    expect(confirmOnTarget).toHaveBeenCalledWith('Archive all 2 older sessions?');
    expect(api.stopSession.mock.calls).toEqual([['a']]);
    expect(api.archiveSession.mock.calls).toEqual([
      ['a', 1],
      ['b', 1],
    ]);
    expect([a.archived, b.archived]).toEqual([1, 1]);
    expect(env.pollActiveSessions).toHaveBeenCalledOnce();
    expect(env.loadProjects).toHaveBeenCalledOnce();
  });

  test('one session is "session", and the answer no archives nothing', async () => {
    env.sessionMap = new Map([['a', session('a')]]);
    confirmOnTarget.mockReturnValue(false);
    await archiveOlderSessions(['a']);
    expect(confirmOnTarget).toHaveBeenCalledWith('Archive all 1 older session?');
    expect(api.archiveSession).not.toHaveBeenCalled();
    expect(env.loadProjects).not.toHaveBeenCalled();
  });

  test('nothing to archive does not ask', async () => {
    env.sessionMap = new Map([['c', session('c', { archived: 1 })]]);
    await archiveOlderSessions(['c', 'missing']);
    expect(confirmOnTarget).not.toHaveBeenCalled();
  });
});

test('toggleArchive hands the session and the list env to the archive toggle', async () => {
  const s = session('a');
  await toggleArchive(s);
  expect(toggleSessionArchive).toHaveBeenCalledWith(s, env);
});

describe('toggleSessionStar', () => {
  test('a pin with its tint is kept as main answered', async () => {
    api.toggleStar.mockResolvedValue({ starred: true, starTint: 3 });
    const s = session('a');
    await toggleSessionStar(s);
    expect(api.toggleStar).toHaveBeenCalledWith('a');
    expect(s.starred).toBe(1);
    expect(s.starTint).toBe(3);
    expect(env.refreshSidebar).toHaveBeenCalledWith({ resort: true, reason: 'sessions' });
  });

  test('a pin with no tint keeps null', async () => {
    api.toggleStar.mockResolvedValue({ starred: true });
    const s = session('a');
    await toggleSessionStar(s);
    expect([s.starred, s.starTint]).toEqual([1, null]);
  });

  test('an older main answered with the flag alone', async () => {
    api.toggleStar.mockResolvedValue(true);
    const s = session('a');
    await toggleSessionStar(s);
    expect([s.starred, s.starTint]).toEqual([1, null]);
  });

  test('an unpin clears the star and the tint', async () => {
    api.toggleStar.mockResolvedValue({ starred: false, starTint: 2 });
    const s = session('a', { starred: 1, starTint: 2 });
    await toggleSessionStar(s);
    expect([s.starred, s.starTint]).toEqual([0, null]);
  });

  test('an empty answer unpins', async () => {
    api.toggleStar.mockResolvedValue(null);
    const s = session('a', { starred: 1 });
    await toggleSessionStar(s);
    expect([s.starred, s.starTint]).toEqual([0, null]);
  });
});

describe('stopOrDismiss', () => {
  test('a session that never started is dismissed', () => {
    env.isDismissibleSession = (id) => id === 'a';
    stopOrDismiss('a');
    expect(env.dismissSession).toHaveBeenCalledWith('a');
    expect(env.confirmAndStopSession).not.toHaveBeenCalled();
  });

  test('any other session is stopped after a confirmation', () => {
    env.isDismissibleSession = () => false;
    stopOrDismiss('a');
    expect(env.confirmAndStopSession).toHaveBeenCalledWith('a');
    expect(env.dismissSession).not.toHaveBeenCalled();
  });

  test('without the page function it fails as the global did', () => {
    expect(() => stopOrDismiss('a')).toThrow(new ReferenceError('isDismissibleSession is not defined'));
  });
});

test('folderOfSession finds the folder holding the session in either cache', () => {
  const inAll = folder('/a', [session('x')]);
  const inShown = folder('/b', [session('y')]);
  env.cachedAllProjects = [inAll];
  env.cachedProjects = [inShown];
  expect(folderOfSession('x')).toBe(inAll);
  expect(folderOfSession('y')).toBe(inShown);
  expect(folderOfSession('z')).toBeUndefined();
});
