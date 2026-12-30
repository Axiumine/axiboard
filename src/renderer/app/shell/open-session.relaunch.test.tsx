// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new session that failed to start is started again as the launch it was (open-session.ts): the options of its
// launch, as a new session, and not a resume with the defaults of its folder. The collaborators are doubles; state
// and the replaceable chains are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writableEntry } from '../../../../testing/apptest-entry';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { must } from '../../../../testing/must';

const doubles = vi.hoisted(() => ({
  createTerminalEntry: vi.fn(),
  destroySession: vi.fn(),
  fitAndScroll: vi.fn(),
  safeFit: vi.fn(),
  showSession: vi.fn(),
  setSessionMcpActive: vi.fn(),
  openRawTerminalSession: vi.fn(),
  resolveDefaultSessionOptions: vi.fn(),
  injectPendingIntoTree: vi.fn(),
  endTerminalReplay: vi.fn(),
  refreshSidebar: vi.fn(),
  pollActiveSessions: vi.fn(),
  updateTerminalHeader: vi.fn(),
  loadProjects: vi.fn(),
  rememberLaunchSpec: vi.fn(),
  readLaunchSpecs: vi.fn(),
  alertOnTarget: vi.fn(),
  confirmOnTarget: vi.fn(),
  listenOnBothWindows: vi.fn(),
}));

vi.mock('../../terminal/terminal-manager', () => ({
  createTerminalEntry: doubles.createTerminalEntry,
  destroySession: doubles.destroySession,
  fitAndScroll: doubles.fitAndScroll,
  safeFit: doubles.safeFit,
  showSession: doubles.showSession,
}));
vi.mock('../../views/files/file-panel', () => ({ setSessionMcpActive: doubles.setSessionMcpActive }));
vi.mock('../../views/dialogs/session-launch', () => ({
  openRawTerminalSession: doubles.openRawTerminalSession,
  resolveDefaultSessionOptions: doubles.resolveDefaultSessionOptions,
}));
vi.mock('../../views/projects/helpers-island', () => ({ projectHelpers: () => ({ injectPendingIntoTree: doubles.injectPendingIntoTree }) }));
vi.mock('../../views/session-window/session-window', () => ({ endTerminalReplay: doubles.endTerminalReplay }));
vi.mock('./sidebar-controls', () => ({ refreshSidebar: doubles.refreshSidebar }));
vi.mock('./running', () => ({ pollActiveSessions: doubles.pollActiveSessions, updateTerminalHeader: doubles.updateTerminalHeader }));
vi.mock('./projects', () => ({ loadProjects: doubles.loadProjects }));
vi.mock('../../views/split/launch-specs', () => ({ rememberLaunchSpec: doubles.rememberLaunchSpec, readLaunchSpecs: doubles.readLaunchSpecs }));
vi.mock('../../views/sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: doubles.alertOnTarget, confirmOnTarget: doubles.confirmOnTarget }));
vi.mock('../../views/sidebar/page-lookups', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../views/sidebar/page-lookups')>()),
  listenOnBothWindows: doubles.listenOnBothWindows,
}));

import * as open from './open-session';
import { app, ELEMENT_IDS, ideLostSessions, openSessions, pendingSessions, sessionMap } from './state';
import type { AppSession, PendingSession } from './state';
import * as sessionLaunch from '../../views/dialogs/session-launch';
import * as sessionWindow from '../../views/session-window/session-window';
import { setReplayHooks } from '../../terminal/replay-hooks';
import { setLaunchDialogs } from './seams';

setLaunchDialogs({ sessionLaunch });
setReplayHooks(sessionWindow);

const api = {
  openTerminal: vi.fn(),
  getEffectiveSettings: vi.fn(),
  getShellProfiles: vi.fn(),
  archiveSession: vi.fn(),
  getSessionLaunch: vi.fn(),
};

/** The value, which a test knows is there. */
function some<T>(value: T | undefined): T {
  return must(value, 'the value');
}

/** A terminal entry the double of createTerminalEntry hands out. */
function entryDouble() {
  return writableEntry({ closed: false });
}

beforeEach(() => {
  for (const fn of Object.values(doubles)) fn.mockReset();
  for (const fn of Object.values(api)) fn.mockReset();
  doubles.pollActiveSessions.mockResolvedValue(undefined);
  doubles.loadProjects.mockResolvedValue(undefined);
  doubles.readLaunchSpecs.mockReturnValue({});
  api.getSessionLaunch.mockResolvedValue(null);
  setApi(api);
  for (const id of Object.values(ELEMENT_IDS)) {
    const node = document.createElement('div');
    node.id = id;
    document.body.append(node);
  }
  app.cachedProjects = [];
  app.cachedAllProjects = [];
  app.gridViewActive = false;
  app.activeSessionId = null;
});

afterEach(() => {
  document.body.innerHTML = '';
  openSessions.clear();
  pendingSessions.clear();
  ideLostSessions.clear();
  sessionMap().clear();
  dropApi();
});

describe('a new session that failed to start, started again', () => {
  const launch = { projectPath: '/p', projectId: 'proj1', trackId: 'tr1' };
  const planItem = { file: 'plan.md', itemText: 'Do the thing' };
  const options = { model: 'opus', dangerouslySkipPermissions: false, forkFrom: 'src-session', planItem, scheduleId: 'sch1', initialPrompt: 'go', launch: { parent: 'boss' }, runtime: 'codex' };
  /** What main was asked at the first start: the options with the project and the track filed in. */
  const first = { ...options, projectId: 'proj1', trackId: 'tr1' };

  /** The row of the session the failed launch left, as the sidebar hands it to a click. */
  async function failedLaunch(asked: Record<string, unknown> | null = options, from: { projectPath: string; projectId?: string; trackId?: string } = launch) {
    doubles.createTerminalEntry.mockImplementation((made: { sessionId: string }) => {
      const entry = entryDouble();
      openSessions.set(made.sessionId, entry);
      return entry;
    });
    api.openTerminal.mockResolvedValueOnce({ ok: false, error: 'no CLI' });
    expect(await open.launchNewSession(from, asked)).toBeUndefined();
    const id = [...pendingSessions.keys()].pop();
    return { id: some(id), session: some(sessionMap().get(some(id))) };
  }

  /** Resume in the stopped viewer, which a click on the failed row shows: no options, and the failure is said there. */
  function resumeFromViewer(session: AppSession) {
    return open.openSession(session, undefined, { showFailure: false });
  }

  beforeEach(() => {
    // What the folder's defaults would say instead: a retry that reads them is the bug.
    doubles.resolveDefaultSessionOptions.mockResolvedValue({ dangerouslySkipPermissions: true });
  });

  it('is launched again with the options of its launch, as a new session: filed, forked, planned and linked as before', async () => {
    const { id, session } = await failedLaunch();
    expect(api.openTerminal).toHaveBeenCalledWith(id, '/p', true, first);
    api.openTerminal.mockResolvedValueOnce({ ok: true, mcpActive: 1 });

    expect(await resumeFromViewer(session)).toBeUndefined();
    expect(api.openTerminal).toHaveBeenLastCalledWith(id, '/p', true, first);
    expect(doubles.resolveDefaultSessionOptions).not.toHaveBeenCalled();
    expect(doubles.showSession).toHaveBeenCalledWith(id);
    expect(doubles.setSessionMcpActive).toHaveBeenCalledWith(id, true);
  });

  it('keeps its launch while it fails, and a launch with no options starts again with none', async () => {
    const { id, session } = await failedLaunch({ model: 'opus' });
    api.openTerminal.mockResolvedValueOnce({ ok: false, error: 'still no CLI' });
    expect(await resumeFromViewer(session)).toEqual({ ok: false, error: 'still no CLI' });
    api.openTerminal.mockResolvedValueOnce({ ok: false, error: 'and again' });
    await resumeFromViewer(session);
    expect(api.openTerminal).toHaveBeenLastCalledWith(id, '/p', true, { model: 'opus', projectId: 'proj1', trackId: 'tr1' });

    const plain = await failedLaunch(null, { projectPath: '/q' });
    api.openTerminal.mockResolvedValueOnce({ ok: true });
    await resumeFromViewer(plain.session);
    expect(api.openTerminal).toHaveBeenLastCalledWith(plain.id, '/q', true, null);
    expect(doubles.resolveDefaultSessionOptions).not.toHaveBeenCalled();
  });

  it('a start that throws keeps the launch too, and the options picked in Resume with options win over those of the launch', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { id, session } = await failedLaunch();
    api.openTerminal.mockRejectedValueOnce(new Error('channel closed'));
    expect(await resumeFromViewer(session)).toEqual({ ok: false, error: 'channel closed' });
    api.openTerminal.mockResolvedValueOnce({ ok: true });
    await open.openSession(session, { model: 'sonnet', effort: 'high' });
    expect(api.openTerminal).toHaveBeenLastCalledWith(id, '/p', true, { ...first, model: 'sonnet', effort: 'high' });
    expect(doubles.resolveDefaultSessionOptions).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  /** What main is asked again for a session it had spawned: the launch, less what it records once. */
  const again = { ...first } as Record<string, unknown>;
  delete again.planItem;
  delete again.scheduleId;

  /** A session that main spawned, and that ended before it wrote a transcript: its row is still there, closed. */
  async function endedAtLaunch(asked: Record<string, unknown> | null = options, from: { projectPath: string; projectId?: string; trackId?: string } = launch) {
    doubles.createTerminalEntry.mockImplementation((made: { sessionId: string }) => {
      const entry = entryDouble();
      openSessions.set(made.sessionId, entry);
      return entry;
    });
    api.openTerminal.mockResolvedValueOnce({ ok: true });
    const id = some(await open.launchNewSession(from, asked));
    (some(openSessions.get(id)) as { closed?: boolean }).closed = true;
    (some(pendingSessions.get(id)) as PendingSession & { exited?: boolean }).exited = true;
    return { id, session: some(sessionMap().get(id)) };
  }

  it('one that spawned and ended without a transcript is asked again with its launch, but not for what main recorded once', async () => {
    const { id, session } = await endedAtLaunch();
    expect(api.openTerminal).toHaveBeenLastCalledWith(id, '/p', true, first);
    expect(some(pendingSessions.get(id)).launch).toEqual({ options: again, started: true });

    // Main finds in its cache whether it has a transcript to resume or none: not a new session by the renderer's say.
    api.openTerminal.mockResolvedValueOnce({ ok: true });
    expect(await resumeFromViewer(session)).toBeUndefined();
    expect(api.openTerminal).toHaveBeenLastCalledWith(id, '/p', false, again);
    expect(doubles.resolveDefaultSessionOptions).not.toHaveBeenCalled();
    expect(some(pendingSessions.get(id)).launch).toEqual({ options: again, started: true });
  });

  it('keeps the launch of one that ends again, and remembers what was picked in Resume with options', async () => {
    const { id, session } = await endedAtLaunch();
    api.openTerminal.mockResolvedValueOnce({ ok: false, error: 'no CLI' });
    await resumeFromViewer(session);
    expect(some(pendingSessions.get(id)).launch).toEqual({ options: again, started: true });

    api.openTerminal.mockResolvedValueOnce({ ok: true });
    await open.openSession(session, { model: 'sonnet' });
    expect(api.openTerminal).toHaveBeenLastCalledWith(id, '/p', false, { ...again, model: 'sonnet' });
    (some(openSessions.get(id)) as { closed?: boolean }).closed = true;
    api.openTerminal.mockResolvedValueOnce({ ok: true });
    await resumeFromViewer(session);
    expect(api.openTerminal).toHaveBeenLastCalledWith(id, '/p', false, { ...again, model: 'sonnet' });
  });

  it('a launch with no options, or only ones main records once, asks again with none', async () => {
    const plain = await endedAtLaunch(null, { projectPath: '/q' });
    expect(some(pendingSessions.get(plain.id)).launch).toEqual({ options: null, started: true });
    api.openTerminal.mockResolvedValueOnce({ ok: true });
    await resumeFromViewer(plain.session);
    expect(api.openTerminal).toHaveBeenLastCalledWith(plain.id, '/q', false, null);

    const once = await endedAtLaunch({ planItem, scheduleId: 'sch1' }, { projectPath: '/r' });
    expect(some(pendingSessions.get(once.id)).launch).toEqual({ options: null, started: true });
    api.openTerminal.mockResolvedValueOnce({ ok: true });
    await resumeFromViewer(once.session);
    expect(api.openTerminal).toHaveBeenLastCalledWith(once.id, '/r', false, null);
    expect(doubles.resolveDefaultSessionOptions).not.toHaveBeenCalled();
  });

  it('a row that has no launch (one found running, one restored) is resumed as any session, with the defaults of its folder and its CLI', async () => {
    const session: AppSession = { sessionId: 'found-1', summary: 'Found', projectPath: '/p', runtime: 'codex' };
    sessionMap().set('found-1', session);
    pendingSessions.set('found-1', { session, projectPath: '/p' });
    doubles.createTerminalEntry.mockReturnValue(entryDouble());
    api.openTerminal.mockResolvedValueOnce({ ok: true });
    await resumeFromViewer(session);
    expect(api.openTerminal).toHaveBeenLastCalledWith('found-1', '/p', false, { dangerouslySkipPermissions: true, runtime: 'codex' });
    expect(some(pendingSessions.get('found-1')).launch).toBeUndefined();
  });

  it('a session with no row here and no transcript is started again as the launch its start left in the storage of the launches', async () => {
    const session: AppSession = { sessionId: 'handed-1', summary: 'New session', projectPath: '/p', runtime: 'claude', messageCount: 0 };
    sessionMap().set('handed-1', session);
    const stored = { model: 'sonnet', effort: 'high', projectId: 'proj1', runtime: 'claude' };
    doubles.readLaunchSpecs.mockReturnValue({ 'handed-1': { project: { projectPath: '/p', projectId: 'proj1', trackId: null }, options: stored, savedAt: 1 } });
    doubles.createTerminalEntry.mockImplementation((made: { sessionId: string }) => {
      const entry = entryDouble();
      openSessions.set(made.sessionId, entry);
      return entry;
    });
    api.openTerminal.mockResolvedValue({ ok: true });
    await resumeFromViewer(session);
    expect(api.openTerminal).toHaveBeenLastCalledWith('handed-1', '/p', false, stored);
    // What Resume with options picks goes over it.
    (some(openSessions.get('handed-1')) as { closed?: boolean }).closed = true;
    await open.openSession(session, { permissionMode: 'acceptEdits' });
    expect(api.openTerminal).toHaveBeenLastCalledWith('handed-1', '/p', false, { ...stored, permissionMode: 'acceptEdits' });
    expect(doubles.resolveDefaultSessionOptions).not.toHaveBeenCalled();
    expect(pendingSessions.has('handed-1')).toBe(false);
  });

  it('a session with a transcript is resumed with the defaults of its folder, whatever its start left in the storage', async () => {
    const session: AppSession = { sessionId: 'written-1', summary: 'Fix', projectPath: '/p', runtime: 'claude', messageCount: 5 };
    sessionMap().set('written-1', session);
    doubles.readLaunchSpecs.mockReturnValue({ 'written-1': { project: { projectPath: '/p', projectId: null, trackId: null }, options: { model: 'sonnet' }, savedAt: 1 } });
    doubles.resolveDefaultSessionOptions.mockResolvedValue({ dangerouslySkipPermissions: true });
    doubles.createTerminalEntry.mockReturnValue(entryDouble());
    api.openTerminal.mockResolvedValueOnce({ ok: true });
    await resumeFromViewer(session);
    expect(api.openTerminal).toHaveBeenLastCalledWith('written-1', '/p', false, { dangerouslySkipPermissions: true, runtime: 'claude' });
  });

  it('what a session was started with is the launch on its row, whatever the storage of the launches says', async () => {
    const session: AppSession = { sessionId: 'row-1', projectPath: '/p', messageCount: 3 };
    doubles.readLaunchSpecs.mockReturnValue({ 'row-1': { project: { projectPath: '/p', projectId: null, trackId: null }, options: { model: 'sonnet' }, savedAt: 1 } });
    pendingSessions.set('row-1', { session, projectPath: '/p', launch: { options: { model: 'opus' }, started: true } });
    expect(await open.launchOf(session)).toEqual({ options: { model: 'opus' }, started: true });
    pendingSessions.set('row-1', { session, projectPath: '/p', launch: { options: null } });
    expect(await open.launchOf(session)).toEqual({ options: null });
  });

  it('what a session with no row was started with is what main kept, else the storage of the launches without what main records once, and none for a terminal', async () => {
    const session: AppSession = { sessionId: 'none-1', projectPath: '/p' };
    doubles.readLaunchSpecs.mockReturnValue({ 'none-1': { project: { projectPath: '/p', projectId: null, trackId: null }, options: { model: 'sonnet', scheduleId: 'sch1' }, savedAt: 1 } });
    expect(await open.launchOf(session)).toEqual({ options: { model: 'sonnet' }, started: true });
    expect(await open.launchOf({ ...session, type: 'terminal' })).toBeUndefined();
    doubles.readLaunchSpecs.mockReturnValue({ 'none-1': { project: { projectPath: '/p', projectId: null, trackId: null }, options: {}, savedAt: 1 } });
    expect(await open.launchOf(session)).toEqual({ options: null, started: true });
    doubles.readLaunchSpecs.mockReturnValue({});
    expect(await open.launchOf(session)).toBeUndefined();

    // Main kept the whole launch: that, and not the storage, which has less.
    doubles.readLaunchSpecs.mockReturnValue({ 'none-1': { project: { projectPath: '/p', projectId: null, trackId: null }, options: { model: 'sonnet' }, savedAt: 1 } });
    api.getSessionLaunch.mockResolvedValue({ options: first });
    expect(await open.launchOf(session)).toEqual({ options: again, started: true });
    expect(api.getSessionLaunch).toHaveBeenLastCalledWith('none-1');
    api.getSessionLaunch.mockResolvedValue({ options: null });
    expect(await open.launchOf(session)).toEqual({ options: null, started: true });
    // It is not asked for a terminal, nor for a session with a transcript.
    api.getSessionLaunch.mockClear();
    await open.launchOf({ ...session, type: 'terminal' });
    await open.launchOf({ ...session, messageCount: 2 });
    expect(api.getSessionLaunch).not.toHaveBeenCalled();
  });

  it('a session whose row the lists took away, ended before its transcript, is started again with the whole launch main kept: first prompt, fork source, worktree', async () => {
    const { id, session } = await endedAtLaunch({ ...options, worktree: true, worktreeName: 'wt' });
    // The next loadProjects drops the row (or the window reloaded): only main knows the launch now.
    pendingSessions.delete(id);
    const whole = { ...first, worktree: true, worktreeName: 'wt' };
    api.getSessionLaunch.mockResolvedValue({ options: whole });
    api.openTerminal.mockResolvedValueOnce({ ok: true });
    expect(await resumeFromViewer(session)).toBeUndefined();
    expect(api.getSessionLaunch).toHaveBeenCalledWith(id);
    expect(api.openTerminal).toHaveBeenLastCalledWith(id, '/p', false, { ...again, worktree: true, worktreeName: 'wt' });
    expect(doubles.resolveDefaultSessionOptions).not.toHaveBeenCalled();
  });

  it('a session another window started again with other options, and brought back here, is started with the newest launch, and the row here catches up', async () => {
    const { id, session } = await endedAtLaunch();
    expect(some(pendingSessions.get(id)).launch).toEqual({ options: again, started: true });
    // A session window restarted it with Resume with config (main kept that start), then closed: this row is the first launch.
    const newest = { ...again, model: 'sonnet', permissionMode: 'acceptEdits' };
    api.getSessionLaunch.mockResolvedValue({ options: { ...newest, planItem } });
    expect(await open.launchOf(session)).toEqual({ options: newest, started: true });
    expect(some(pendingSessions.get(id)).launch).toEqual({ options: newest, started: true });
    expect(api.getSessionLaunch).toHaveBeenCalledWith(id);

    api.openTerminal.mockResolvedValueOnce({ ok: true });
    expect(await resumeFromViewer(session)).toBeUndefined();
    expect(api.openTerminal).toHaveBeenLastCalledWith(id, '/p', false, newest);
    // What is picked in Resume with config goes over it, and is what the row keeps.
    (some(openSessions.get(id)) as { closed?: boolean }).closed = true;
    api.openTerminal.mockResolvedValueOnce({ ok: true });
    await open.openSession(session, { model: 'opus' });
    expect(api.openTerminal).toHaveBeenLastCalledWith(id, '/p', false, { ...newest, model: 'opus' });
    expect(some(pendingSessions.get(id)).launch).toEqual({ options: { ...newest, model: 'opus' }, started: true });
  });

  it('a launch that never started is the one on its row, and main is not asked; one that started, and main kept none of or could not say, is too', async () => {
    const failed = await failedLaunch();
    api.getSessionLaunch.mockResolvedValue({ options: { model: 'sonnet' } });
    expect(await open.launchOf(failed.session)).toEqual({ options: first });
    expect(api.getSessionLaunch).not.toHaveBeenCalled();

    const ended = await endedAtLaunch();
    api.getSessionLaunch.mockResolvedValue(null);
    expect(await open.launchOf(ended.session)).toEqual({ options: again, started: true });
    api.getSessionLaunch.mockRejectedValue(new Error('channel closed'));
    expect(await open.launchOf(ended.session)).toEqual({ options: again, started: true });
    expect(api.getSessionLaunch).toHaveBeenCalledTimes(2);
  });

  it('a row with no launch (one found running) is given the launch main kept of the session', async () => {
    const session: AppSession = { sessionId: 'found-2', summary: 'Found', projectPath: '/p', runtime: 'claude', messageCount: 0 };
    pendingSessions.set('found-2', { session, projectPath: '/p' });
    api.getSessionLaunch.mockResolvedValue({ options: { model: 'sonnet' } });
    expect(await open.launchOf(session)).toEqual({ options: { model: 'sonnet' }, started: true });
    expect(some(pendingSessions.get('found-2')).launch).toEqual({ options: { model: 'sonnet' }, started: true });
  });

  it('a launch main could not give is the storage of the launches, and a start goes on', async () => {
    const session: AppSession = { sessionId: 'lost-1', summary: 'New session', projectPath: '/p', runtime: 'claude', messageCount: 0 };
    sessionMap().set('lost-1', session);
    doubles.readLaunchSpecs.mockReturnValue({ 'lost-1': { project: { projectPath: '/p', projectId: null, trackId: null }, options: { model: 'sonnet' }, savedAt: 1 } });
    api.getSessionLaunch.mockRejectedValue(new Error('no handler'));
    doubles.createTerminalEntry.mockReturnValue(entryDouble());
    api.openTerminal.mockResolvedValueOnce({ ok: true });
    await resumeFromViewer(session);
    expect(api.openTerminal).toHaveBeenLastCalledWith('lost-1', '/p', false, { model: 'sonnet' });
  });

  it('a launch that started first time keeps its launch, as one that started', async () => {
    doubles.createTerminalEntry.mockReturnValue(entryDouble());
    api.openTerminal.mockResolvedValue({ ok: true });
    const id = some(await open.launchNewSession(launch, options));
    expect(some(pendingSessions.get(id)).launch).toEqual({ options: again, started: true });
  });

  it('marks the launch as started on its row, whichever id the row has by then', async () => {
    doubles.createTerminalEntry.mockReturnValue(entryDouble());
    // Codex: main tells the real id before it answers, and the renderer re-keys the row under it.
    api.openTerminal.mockImplementation((tempId: string) => {
      const row = some(pendingSessions.get(tempId));
      pendingSessions.delete(tempId);
      pendingSessions.set('real-id', row);
      return Promise.resolve({ ok: true });
    });
    await open.launchNewSession(launch, options);
    expect(some(pendingSessions.get('real-id')).launch).toEqual({ options: again, started: true });
  });
});
