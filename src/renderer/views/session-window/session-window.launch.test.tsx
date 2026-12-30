// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session a session window shows is started by the main window and handed over: one started from this window, or one
// the main window popped out. When its CLI ends before it writes a transcript, Resume in this window starts it again with
// the options of its launch, as in the main window: not with the defaults of its folder. The real session-window and
// open-session run together; their collaborators are doubles.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const doubles = vi.hoisted(() => {
  history.replaceState(null, '', '/?sessionWindow=s1');
  return {
    createTerminalEntry: vi.fn(),
    showSession: vi.fn(),
    resolveDefaultSessionOptions: vi.fn(),
    endTerminalReplay: vi.fn(),
    readLaunchSpecs: vi.fn(),
  };
});

vi.mock('../../terminal/terminal-manager', () => ({
  createTerminalEntry: doubles.createTerminalEntry,
  destroySession: vi.fn(),
  fitAndScroll: vi.fn(),
  safeFit: vi.fn(),
  showSession: doubles.showSession,
  flushTerminalBuffer: vi.fn(),
  persistedTerminalSessions: () => [],
  wrapShowSession: vi.fn(),
}));
vi.mock('../../views/files/file-panel', () => ({ setSessionMcpActive: vi.fn() }));
vi.mock('../dialogs/session-launch', () => ({
  openRawTerminalSession: vi.fn(),
  resolveDefaultSessionOptions: doubles.resolveDefaultSessionOptions,
  wrapOpenRawTerminalSession: vi.fn(),
  startFailedElsewhere: vi.fn(),
}));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ injectPendingIntoTree: vi.fn() }) }));
vi.mock('../../app/shell/sidebar-controls', () => ({ refreshSidebar: vi.fn() }));
vi.mock('../../app/shell/running', () => ({ pollActiveSessions: vi.fn(), updateTerminalHeader: vi.fn() }));
vi.mock('../../app/shell/projects', () => ({ loadProjects: vi.fn() }));
vi.mock('../split/launch-specs', () => ({ rememberLaunchSpec: vi.fn(), readLaunchSpecs: doubles.readLaunchSpecs }));
vi.mock('../sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: vi.fn(), confirmOnTarget: vi.fn() }));
vi.mock('../grid/grid-view', () => ({ wrapNavigateSession: vi.fn() }));
vi.mock('../../ui/tool-window', () => ({ setupWindowPin: vi.fn() }));
vi.mock('../tiles/tile-view', () => ({
  placeTileSplit: vi.fn(),
  removeFromSplit: vi.fn(),
  tileCurrentId: (id: string) => id,
  tileStore: () => ({ all: () => [], drop: vi.fn() }),
  tileViewState: () => ({ tileState: undefined }),
}));

import * as sw from './session-window';
import { launchOf, openSession } from '../../app/shell/open-session';
import { launchSettingsOf } from '../../app/shell/launch-record';
import { app, openSessions, pendingSessions, sessionMap } from '../../app/shell/state';
import type { AppSession } from '../../app/shell/state';
import { must } from '../../../../testing/must';
import * as sessionLaunch from '../dialogs/session-launch';
import { setLaunchDialogs } from '../../app/shell/seams';
import { setReplayHooks } from '../../terminal/replay-hooks';

setLaunchDialogs({ sessionLaunch });
setReplayHooks(sw);

const api = { openTerminal: vi.fn(), getSessionLaunch: vi.fn() };
const project = { projectPath: '/work/p', projectId: 'proj1', trackId: 'tr1' };
const asked = { model: 'sonnet', effort: 'high', permissionMode: 'plan', runtime: 'claude' };
/** What main was asked to start it with: the options, with the project and the track it is filed in. */
const launch = { ...asked, projectId: 'proj1', trackId: 'tr1' };

/** The session as this window has it once it adopted it (sessionToOpen): in the session map, with no transcript. */
function adopted(sessionId: string): AppSession {
  const session: AppSession = { sessionId, summary: 'New session', projectPath: '/work/p', runtime: 'claude', archived: 0 };
  sessionMap().set(sessionId, session);
  return session;
}

beforeEach(() => {
  for (const fn of [...Object.values(doubles), ...Object.values(api)]) fn.mockReset();
  // Main kept no launch, unless a test says it did.
  api.getSessionLaunch.mockResolvedValue(null);
  doubles.createTerminalEntry.mockReturnValue({ terminal: { write: vi.fn() }, closed: false });
  // What the folder's defaults would say instead: a resume that reads them is the bug.
  doubles.resolveDefaultSessionOptions.mockResolvedValue({ model: '', effort: '', permissionMode: null });
  doubles.readLaunchSpecs.mockReturnValue({});
  app.cachedProjects = [];
  app.cachedAllProjects = [];
  Reflect.set(window, 'api', api);
});

afterEach(() => {
  vi.restoreAllMocks();
  openSessions.clear();
  pendingSessions.clear();
  sessionMap().clear();
  Reflect.deleteProperty(window, 'api');
});

test('a session started from the session window, ended before its transcript, is resumed here with its launch', async () => {
  vi.spyOn(sw.sessionWindowPage.calls, 'relayToMainWindow').mockImplementation(() => {
    adopted('new');
    return Promise.resolve('new');
  });
  expect(await sw.launchFromSessionWindow(project, asked, { focus: false })).toBe('new');

  api.openTerminal.mockResolvedValue({ ok: true });
  await openSession(must(sessionMap().get('new')));
  expect(api.openTerminal).toHaveBeenCalledOnce();
  expect(api.openTerminal).toHaveBeenCalledWith('new', '/work/p', false, launch);
  expect(doubles.resolveDefaultSessionOptions).not.toHaveBeenCalled();
  expect(doubles.showSession).toHaveBeenCalledWith('new');
});

test('Resume with options here keeps what the launch chose that the options picked do not say', async () => {
  vi.spyOn(sw.sessionWindowPage.calls, 'relayToMainWindow').mockImplementation(() => {
    adopted('new');
    return Promise.resolve('new');
  });
  await sw.launchFromSessionWindow(project, { ...asked, planItem: { itemText: 'x' }, initialPrompt: 'go' });

  api.openTerminal.mockResolvedValue({ ok: true });
  await openSession(must(sessionMap().get('new')), { permissionMode: 'acceptEdits' });
  // The plan item is main's to record once, and it did: it is not asked again. The prompt and the rest are.
  expect(api.openTerminal).toHaveBeenCalledWith('new', '/work/p', false, { ...launch, initialPrompt: 'go', permissionMode: 'acceptEdits' });
});

test('a session of a start that did not come back has no launch here, and is resumed with the defaults of its folder', async () => {
  vi.spyOn(sw.sessionWindowPage.calls, 'relayToMainWindow').mockResolvedValue(null);
  expect(await sw.launchFromSessionWindow(project, asked)).toBeUndefined();
  expect(pendingSessions.size).toBe(0);

  const session = adopted('other');
  api.openTerminal.mockResolvedValue({ ok: true });
  await openSession(session);
  expect(api.openTerminal).toHaveBeenCalledWith('other', '/work/p', false, { model: '', effort: '', permissionMode: null, runtime: 'claude' });
});

/**
 * A session the main window popped out here, as this window has it: in the lists main sent (a session that is still
 * starting is listed with no messages), with no row of its own; and what every start left in the storage of the launches.
 */
function poppedOut(sessionId: string): AppSession {
  doubles.readLaunchSpecs.mockReturnValue({ [sessionId]: { project: { projectPath: '/work/p', projectId: 'proj1', trackId: 'tr1' }, options: launch, savedAt: 1 } });
  const session: AppSession = { sessionId, summary: 'New session', projectPath: '/work/p', runtime: 'claude', archived: 0, messageCount: 0, projectId: 'proj1' };
  sessionMap().set(sessionId, session);
  return session;
}

test('a session the main window popped out here, ended before its transcript, is resumed here with its launch', async () => {
  poppedOut('popped');
  const session = must(await sw.sessionToOpen('popped'));
  expect(pendingSessions.has('popped')).toBe(false);

  api.openTerminal.mockResolvedValue({ ok: true });
  await openSession(session);
  expect(api.openTerminal).toHaveBeenCalledOnce();
  expect(api.openTerminal).toHaveBeenCalledWith('popped', '/work/p', false, launch);
  expect(doubles.resolveDefaultSessionOptions).not.toHaveBeenCalled();
});

test('Resume with config opens, for a session the main window popped out here, with what its launch chose', async () => {
  const session = poppedOut('popped');
  expect(launchSettingsOf(await launchOf(session), 'claude')).toEqual({ model: 'sonnet', effort: 'high', permissionMode: 'plan' });
});

/** What main kept of the start that spawned it: the options as the main window asked for them, with what only that launch has. */
const whole = { ...launch, initialPrompt: 'go', forkFrom: 'src-session', worktree: true, worktreeName: 'wt', planItem: { itemText: 'x' }, scheduleId: 'sch1' };

test('a session the main window popped out here, ended before its transcript, is resumed here with its whole launch: first prompt, fork source, worktree', async () => {
  const session = poppedOut('popped');
  api.getSessionLaunch.mockResolvedValue({ options: whole });
  api.openTerminal.mockResolvedValue({ ok: true });
  await openSession(session);
  expect(api.getSessionLaunch).toHaveBeenCalledWith('popped');
  // Not as a new session by this window's say (main finds it has no transcript); what main records once is not asked again.
  expect(api.openTerminal).toHaveBeenCalledWith('popped', '/work/p', false, { ...launch, initialPrompt: 'go', forkFrom: 'src-session', worktree: true, worktreeName: 'wt' });
  expect(doubles.resolveDefaultSessionOptions).not.toHaveBeenCalled();
});

test('Resume with config here opens with the whole launch, and what is picked in it wins', async () => {
  const session = poppedOut('popped');
  api.getSessionLaunch.mockResolvedValue({ options: { ...whole, model: 'opus' } });
  expect(launchSettingsOf(await launchOf(session), 'claude')).toMatchObject({ model: 'opus', effort: 'high', permissionMode: 'plan' });
  api.openTerminal.mockResolvedValue({ ok: true });
  await openSession(session, { permissionMode: 'acceptEdits' });
  expect(api.openTerminal).toHaveBeenCalledWith('popped', '/work/p', false, expect.objectContaining({ model: 'opus', initialPrompt: 'go', forkFrom: 'src-session', permissionMode: 'acceptEdits' }));
});

test('a session main kept no launch of is resumed from the storage of the launches, and so is one that main could not be asked about', async () => {
  const session = poppedOut('popped');
  api.openTerminal.mockResolvedValue({ ok: true });
  await openSession(session);
  expect(api.openTerminal).toHaveBeenLastCalledWith('popped', '/work/p', false, launch);

  api.getSessionLaunch.mockRejectedValue(new Error('channel closed'));
  await openSession(session);
  expect(api.openTerminal).toHaveBeenLastCalledWith('popped', '/work/p', false, launch);
});

test('a session with a transcript, or whose launch never started here, does not ask main for a launch; one that started here is told the newest by main', async () => {
  const unstarted = poppedOut('unstarted');
  pendingSessions.set('unstarted', { session: unstarted, projectPath: '/work/p', launch: { options: { model: 'opus' } } });
  expect(await launchOf(unstarted)).toEqual({ options: { model: 'opus' } });
  const written = poppedOut('written');
  written.messageCount = 4;
  expect(await launchOf(written)).toBeUndefined();
  expect(api.getSessionLaunch).not.toHaveBeenCalled();

  // Its row, from the first start here, is behind a restart that another window made: main has the last launch.
  const own = poppedOut('own');
  pendingSessions.set('own', { session: own, projectPath: '/work/p', launch: { options: { model: 'opus' }, started: true } });
  expect(await launchOf(own)).toEqual({ options: { model: 'opus' }, started: true });
  api.getSessionLaunch.mockResolvedValue({ options: { model: 'sonnet', initialPrompt: 'go' } });
  expect(await launchOf(own)).toEqual({ options: { model: 'sonnet', initialPrompt: 'go' }, started: true });
  expect(api.getSessionLaunch).toHaveBeenCalledWith('own');
});

test('a session that the app never launched has no launch here, and is resumed with the defaults of its folder', async () => {
  const session = adopted('old');
  api.openTerminal.mockResolvedValue({ ok: true });
  await openSession(session);
  expect(api.openTerminal).toHaveBeenCalledWith('old', '/work/p', false, { model: '', effort: '', permissionMode: null, runtime: 'claude' });
  expect(launchSettingsOf(await launchOf(session), 'claude')).toBeUndefined();
});

test('a session with a transcript is resumed with the defaults of its folder, whatever its start left in the storage', async () => {
  const session = poppedOut('written');
  session.messageCount = 4;
  api.openTerminal.mockResolvedValue({ ok: true });
  await openSession(session);
  expect(api.openTerminal).toHaveBeenCalledWith('written', '/work/p', false, { model: '', effort: '', permissionMode: null, runtime: 'claude' });
});
