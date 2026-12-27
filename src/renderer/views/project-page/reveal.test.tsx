// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// reveal.ts: bringing a track's sessions, or one session, into sight in the sidebar's drawers.
import { beforeEach, describe, expect, test, vi } from 'vitest';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return {
    call: spyBag('groupSessions', 'paneGroupMode', 'projectForSession', 'refreshProjectDrawer', 'refreshProjectDrawers', 'renderProjectList', 'saveProjectsUi', 'sessionEventTime', 'sessionsWithoutProject', 'setSessionGroupMode'),
    state: spyBag('projectsContent', 'visibleSessionCount'),
    own: spyBag('trackGroupIndex'),
  };
});
const mocks = vi.hoisted(() => ({
  ui: Object.create(null) as Record<string, unknown>,
  sessions: new Map<string, unknown>(),
}));

vi.mock('../projects/drawers-model', () => ({ PANE_GROUP_LIMIT: 3, LATER_FOLDER: { projectPath: 'later' } }));
vi.mock('./shell-page', () => ({ call: bags.call, state: bags.state }));
vi.mock('./shell-calls', () => ({ own: bags.own }));
vi.mock('./shell-state', () => ({ ui: () => mocks.ui, asSession: (session: unknown) => session }));
vi.mock('../../app/shell/state', () => ({ sessionMap: () => mocks.sessions }));

import { sessionsLater } from '../../state/session-later';
import { foldSplit, splitFolded } from '../projects/split-folds';
import { revealSessionInProjects, showTrackInDrawer, trackGroupIndex } from './reveal';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const { call, state, own } = bags;
const project = partly<ShellProject>({ id: 'p1' });
const scroll = vi.fn();
let content: HTMLElement;

const group = (key: string, ids: string[], unlimited = false): { key: string; unlimited: boolean; sessions: Array<{ sessionId: string }> } => ({ key, unlimited, sessions: ids.map((sessionId) => ({ sessionId })) });

beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: scroll, configurable: true });
  mocks.ui = { trackByProject: {}, expandedLists: {}, expandedProjects: {}, otherFolders: {}, otherOpen: false };
  mocks.sessions.clear();
  document.body.replaceChildren();
  content = document.createElement('div');
  document.body.append(content);
  state.projectsContent.mockReturnValue(content);
  state.visibleSessionCount.mockReturnValue(2);
});

describe('showTrackInDrawer', () => {
  function drawer(sections: number): HTMLElement {
    const element = document.createElement('div');
    element.id = 'proj-drawer-p1';
    for (let i = 0; i < sections; i++) {
      const section = document.createElement('div');
      section.className = 'pane-sec';
      element.append(section);
    }
    document.body.append(element);
    return element;
  }

  test('opens the track list in the drawer, grouped by track, and scrolls to the heading of the track', () => {
    const element = drawer(3);
    call.groupSessions.mockReturnValue([{ key: 'a' }, { key: 'b' }]);
    own.trackGroupIndex.mockReturnValue(1);
    showTrackInDrawer(project, 'b');
    expect(mocks.ui).toMatchObject({ trackByProject: { p1: 'b' }, expandedLists: { 'p1:track:b': true }, expandedProjects: { p1: true } });
    expect(call.saveProjectsUi).toHaveBeenCalledTimes(1);
    expect(call.setSessionGroupMode).toHaveBeenCalledWith('track');
    expect(call.renderProjectList).toHaveBeenCalledTimes(1);
    expect(call.refreshProjectDrawer).toHaveBeenCalledWith('p1');
    expect(own.trackGroupIndex).toHaveBeenCalledWith(project, 'b');
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(element.querySelectorAll('.pane-sec')[1]);
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
  });

  test('scrolls to the drawer itself when the heading of the track is not there, and to nothing without a drawer', () => {
    const element = drawer(1);
    own.trackGroupIndex.mockReturnValue(4);
    showTrackInDrawer(project, 'b');
    expect(scroll.mock.contexts[0]).toBe(element);
    element.remove();
    showTrackInDrawer(project, 'b');
    expect(scroll).toHaveBeenCalledTimes(1);
  });
});

describe('trackGroupIndex', () => {
  test('is the place of the track among the groups of the Track view, or -1', () => {
    call.groupSessions.mockReturnValue([{ key: 'a' }, { key: 'general' }]);
    expect(trackGroupIndex(project, 'general')).toBe(1);
    expect(trackGroupIndex(project, 'zzz')).toBe(-1);
    expect(call.groupSessions).toHaveBeenCalledWith(project, 'track');
  });
});

describe('revealSessionInProjects', () => {
  const row = (id: string): HTMLElement => {
    const element = document.createElement('div');
    element.className = 'pane-session';
    element.dataset.sessionId = id;
    content.append(element);
    return element;
  };

  test('knows nothing of a session the app does not have, or a page without the list', () => {
    expect(revealSessionInProjects('s1')).toBe(false);
    mocks.sessions.set('s1', { sessionId: 's1' });
    state.projectsContent.mockReturnValue(null);
    expect(revealSessionInProjects('s1')).toBe(false);
    expect(call.saveProjectsUi).not.toHaveBeenCalled();
  });

  test('opens the project, the group of the session, and scrolls to its row', () => {
    mocks.sessions.set('s3', { sessionId: 's3' });
    call.projectForSession.mockReturnValue({ project });
    call.paneGroupMode.mockReturnValue('track');
    call.groupSessions.mockReturnValue([group('t1', ['s1']), group('t2', ['s0', 's1', 's3'])]);
    const element = row('s3');
    expect(revealSessionInProjects('s3')).toBe(true);
    expect(mocks.ui.expandedProjects).toEqual({ p1: true });
    expect(mocks.ui.expandedLists).toEqual({ 'p1:track:t2': true });
    expect(call.refreshProjectDrawer).toHaveBeenCalledWith('p1');
    expect(call.refreshProjectDrawers).not.toHaveBeenCalled();
    expect(call.saveProjectsUi).toHaveBeenCalledTimes(1);
    expect(call.renderProjectList).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(element);
  });

  test('a session inside the limit, in a group with no limit, or in no group, opens no "+ N more"', () => {
    mocks.sessions.set('s1', { sessionId: 's1' });
    call.projectForSession.mockReturnValue({ project });
    call.paneGroupMode.mockReturnValue('track');
    call.groupSessions.mockReturnValue([group('t1', ['s1'])]);
    revealSessionInProjects('s1');
    call.groupSessions.mockReturnValue([group('t1', ['a', 'b', 's1'], true)]);
    revealSessionInProjects('s1');
    call.groupSessions.mockReturnValue([group('t1', ['a'])]);
    revealSessionInProjects('s1');
    expect(mocks.ui.expandedLists).toEqual({});
  });

  test('the other modes of the drawer have a limit of their own', () => {
    mocks.sessions.set('s5', { sessionId: 's5' });
    call.projectForSession.mockReturnValue({ project });
    call.paneGroupMode.mockReturnValue('folder');
    call.groupSessions.mockReturnValue([group('f1', ['a', 'b', 'c', 's5'])]);
    revealSessionInProjects('s5');
    expect(mocks.ui.expandedLists).toEqual({ 'p1:folder:f1': true });
    call.groupSessions.mockReturnValue([group('f1', ['a', 'b', 's5'])]);
    mocks.ui.expandedLists = {};
    revealSessionInProjects('s5');
    expect(mocks.ui.expandedLists).toEqual({});
  });

  test('a session of no project opens the "No project" drawer and its folder, and the list past the limit', () => {
    mocks.sessions.set('s9', { sessionId: 's9', projectPath: '/demo/loose' });
    call.projectForSession.mockReturnValue(null);
    call.sessionsWithoutProject.mockReturnValue([
      { folder: { projectPath: '/demo/other' }, sessions: [] },
      { folder: { projectPath: '/demo/loose' }, sessions: [{ sessionId: 'a' }, { sessionId: 'b' }, { sessionId: 's9' }] },
    ]);
    expect(revealSessionInProjects('s9')).toBe(false);
    expect(mocks.ui.otherOpen).toBe(true);
    expect(mocks.ui.otherFolders).toEqual({ '/demo/loose': true });
    expect(mocks.ui.expandedLists).toEqual({ 'other:/demo/loose': true });
    expect(call.refreshProjectDrawers).toHaveBeenCalledTimes(1);
    expect(call.refreshProjectDrawer).not.toHaveBeenCalled();
    expect(scroll).not.toHaveBeenCalled();
  });

  test('one that is set aside is in the list of those, not in its folder', () => {
    mocks.sessions.set('s9', { sessionId: 's9', projectPath: '/demo/loose' });
    sessionsLater.set({ isOn: true, bySession: { s9: { until: '2027-01-05T09:00:00.000Z', note: '' } } });
    call.projectForSession.mockReturnValue(null);
    call.sessionsWithoutProject.mockReturnValue([
      { folder: { projectPath: '/demo/loose' }, sessions: [{ sessionId: 'a' }] },
      { folder: { projectPath: 'later' }, sessions: [{ sessionId: 'b' }, { sessionId: 'c' }, { sessionId: 's9' }] },
    ]);
    revealSessionInProjects('s9');
    sessionsLater.set({ isOn: false, bySession: {} });
    expect(mocks.ui.otherFolders).toEqual({ later: true });
    expect(mocks.ui.expandedLists).toEqual({ 'other:later': true });
  });

  test('a session of no project and no folder, or of a folder the list does not have, opens only the drawer', () => {
    mocks.sessions.set('s9', { sessionId: 's9' });
    call.projectForSession.mockReturnValue(null);
    call.sessionsWithoutProject.mockReturnValue([{ folder: { projectPath: '/demo/loose' }, sessions: [{ sessionId: 's9' }] }]);
    revealSessionInProjects('s9');
    expect(mocks.ui.otherOpen).toBe(true);
    expect(mocks.ui.otherFolders).toEqual({});
    expect(mocks.ui.expandedLists).toEqual({});
  });

  describe('a session split in one page with others', () => {
    const at = (sessionId: string, time: number): { sessionId: string; time: number } => ({ sessionId, time });
    const page = (id: string, ...sessions: { sessionId: string }[]): object => ({ id, head: sessions[0], sessions });

    beforeEach(() => {
      sessionStorage.clear();
      call.sessionEventTime.mockImplementation((session: { time: number }) => session.time);
      call.paneGroupMode.mockReturnValue('track');
      call.projectForSession.mockReturnValue({ project });
    });

    test('its folded group opens, the others stay as they are', () => {
      const [a, b, c, d] = [at('a', 9), at('b', 8), at('c', 7), at('d', 6)];
      mocks.sessions.set('d', d);
      call.groupSessions.mockReturnValue([{ key: 't1', unlimited: true, sessions: [a, b, c, d], splits: [page('L1', a, b), page('L2', c, d)] }]);
      foldSplit('L1', true);
      foldSplit('L2', true);
      revealSessionInProjects('d');
      expect([splitFolded('L1'), splitFolded('L2')]).toEqual([true, false]);
    });

    test('its page is listed for another of its sessions: the list needs no more rows', () => {
      const [newest, b, c, old] = [at('newest', 10), at('b', 9), at('c', 8), at('old', 1)];
      mocks.sessions.set('old', old);
      call.groupSessions.mockReturnValue([{ key: 't1', sessions: [b, c, old, newest], splits: [page('L1', old, newest)] }]);
      revealSessionInProjects('old');
      expect(mocks.ui.expandedLists).toEqual({});
    });

    test('outside every project its folded group opens too, and the list past the limit', () => {
      const [a, b, c, d] = [at('a', 9), at('b', 8), at('c', 7), at('d', 6)];
      mocks.sessions.set('d', { ...d, projectPath: '/demo/loose' });
      call.projectForSession.mockReturnValue(null);
      call.sessionsWithoutProject.mockReturnValue([{ folder: { projectPath: '/demo/loose' }, sessions: [a, b, c, d], splits: [page('L1', c, d)] }]);
      foldSplit('L1', true);
      revealSessionInProjects('d');
      expect([splitFolded('L1'), mocks.ui.expandedLists]).toEqual([false, { 'other:/demo/loose': true }]);
    });
  });
});
