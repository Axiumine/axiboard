// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// project-window.ts: a project, or one tab of it, in a window of its own: what the address says, what the main window does for it,
// the switch of tab, and the pages of the Git windows.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { first, must } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return { call: spyBag('drawWithFilesViewFromMain', 'findTreeProject', 'gitGraphRenderCompareView', 'gitGraphRenderFileWindow', 'renderProjectGitTab', 'setProjectTab'), maybe: spyBag('leaveFilesViewForWindow'), own: spyBag('renderOverview', 'showProjectOverview') };
});
type Wrapper = (wrap: () => (...args: unknown[]) => unknown) => void;
const mocks = vi.hoisted(() => ({
  wrapOpenSession: vi.fn<Wrapper>(),
  wrapLaunchNewSession: vi.fn<Wrapper>(),
  wrapShowSession: vi.fn<Wrapper>(),
  wrapSelectSession: vi.fn<Wrapper>(),
  wrapOpenRawTerminalSession: vi.fn<Wrapper>(),
  startFailedElsewhere: vi.fn(),
  isOverviewUnsaved: vi.fn<() => boolean>(),
  leaveOverview: vi.fn<() => Promise<boolean>>(),
  ui: { selectedProjectId: null as string | null },
}));

vi.mock('./shell-page', () => ({ call: bags.call, maybe: bags.maybe }));
vi.mock('./shell-calls', () => ({ own: bags.own }));
vi.mock('../../app/shell/open-session', () => ({ wrapOpenSession: mocks.wrapOpenSession, wrapLaunchNewSession: mocks.wrapLaunchNewSession }));
vi.mock('../../terminal/terminal-manager', () => ({ wrapShowSession: mocks.wrapShowSession }));
vi.mock('../stopped-session/stopped-session', () => ({ wrapSelectSession: mocks.wrapSelectSession }));
vi.mock('../dialogs/session-launch', () => ({ wrapOpenRawTerminalSession: mocks.wrapOpenRawTerminalSession, startFailedElsewhere: mocks.startFailedElsewhere }));
vi.mock('../overview/edit/leave', () => ({ isOverviewUnsaved: mocks.isOverviewUnsaved, leaveOverview: mocks.leaveOverview }));
vi.mock('../projects/helpers-island', () => ({ projectsUi: () => mocks.ui }));

import { app } from '../../app/shell/state';
import { setProjectWindowInfo } from '../../app/shell/window-mode';
import { PROJECT_WINDOW_RUN, installProjectWindow, isMapOwnWindow, openProjectTabWindow, parseProjectWindow, projectWindow, renderGitChangesWindow, renderGitCompareWindow, renderGitFileWindow, showProjectHere, showProjectWindow, switchProjectWindowTab } from './project-window';
import { windowSession } from './window-session';
import type { ProjectWindowInfo } from './project-window';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const { call, maybe, own } = bags;
const project = partly<ShellProject>({ id: 'p1' });
const api = { runInMainWindow: vi.fn(), onRelayedStartFailed: vi.fn<(callback: (startId: string | null, error: string) => void) => () => void>(), switchProjectWindowTab: vi.fn(), openProjectWindow: vi.fn(), tabWindowReady: vi.fn() };
const json = (value: unknown): string => encodeURIComponent(JSON.stringify(value));

function windowOf(extra: Partial<ProjectWindowInfo> = {}): ProjectWindowInfo {
  const info: ProjectWindowInfo = { projectId: 'p1', tab: 'plan', compare: null, file: null, ...extra };
  setProjectWindowInfo(info);
  return info;
}

beforeEach(() => {
  vi.resetAllMocks();
  window.api = partly<typeof window.api>(api);
  mocks.ui.selectedProjectId = null;
  setProjectWindowInfo(null);
  history.replaceState(null, '', '/');
  document.body.className = '';
});

afterEach(() => {
  setProjectWindowInfo(null);
});

describe('parseProjectWindow', () => {
  test('is null in the main window', () => {
    expect(parseProjectWindow('')).toBeNull();
    expect(parseProjectWindow('?tab=plan')).toBeNull();
  });

  test('is the project and its tab, the Overview when there is none', () => {
    expect(parseProjectWindow('?projectWindow=p1&tab=plan')).toEqual({ projectId: 'p1', tab: 'plan', compare: null, file: null });
    expect(parseProjectWindow('?projectWindow=p1')).toMatchObject({ tab: 'overview' });
  });

  test('keeps a comparison that has its repository and its commits', () => {
    const compare = { repo: '/demo/repo', hashes: ['a', 'b'], labels: ['A'], subjects: ['s'] };
    expect(parseProjectWindow(`?projectWindow=p1&compare=${json(compare)}`)?.compare).toEqual(compare);
    for (const bad of [{ repo: 1, hashes: [] }, { repo: '/r', hashes: 'a' }, null, 'text']) {
      expect(parseProjectWindow(`?projectWindow=p1&compare=${json(bad)}`)?.compare).toBeNull();
    }
    expect(parseProjectWindow('?projectWindow=p1&compare=not-json')?.compare).toBeNull();
  });

  test('keeps a file that has its repository and its path', () => {
    const file = { repo: '/demo/repo', path: 'src/a.ts', kind: 'diff' };
    expect(parseProjectWindow(`?projectWindow=p1&file=${json(file)}`)?.file).toEqual(file);
    for (const bad of [{ repo: '/r' }, { repo: '/r', path: '' }, { repo: 2, path: 'a' }]) {
      expect(parseProjectWindow(`?projectWindow=p1&file=${json(bad)}`)?.file).toBeNull();
    }
  });

  test('keeps the repository of a changes window, and no changes when it has none', () => {
    expect(parseProjectWindow(`?projectWindow=p1&changes=${json({ repo: '/demo/repo', extra: 1 })}`)?.changes).toEqual({ repo: '/demo/repo' });
    for (const bad of [{ repo: '' }, { repo: 3 }, null]) {
      expect(parseProjectWindow(`?projectWindow=p1&changes=${json(bad)}`)).not.toHaveProperty('changes');
    }
  });

  test('is null for a query that cannot be read', () => {
    const broken = partly<URLSearchParams>({
      get: () => {
        throw new Error('bad');
      },
    });
    vi.spyOn(globalThis, 'URLSearchParams').mockImplementation(() => broken);
    expect(parseProjectWindow('?projectWindow=p1')).toBeNull();
  });
});

describe('installProjectWindow', () => {
  test('in the main window it leaves the page as it is', () => {
    expect(installProjectWindow()).toBeNull();
    expect(projectWindow()).toBeNull();
    expect(document.body.classList.contains('project-window')).toBe(false);
  });

  test("in a project window it keeps the state and sends the main window's functions there, once the page has loaded", () => {
    history.replaceState(null, '', '/?projectWindow=p1&tab=plan');
    const info = installProjectWindow();
    expect(info).toEqual({ projectId: 'p1', tab: 'plan', compare: null, file: null });
    expect(projectWindow()).toEqual(info);
    expect(document.body.classList.contains('project-window')).toBe(true);
    expect(mocks.wrapOpenSession).not.toHaveBeenCalled();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    const wrappers: Array<[string, Mock<Wrapper>]> = [
      ['openSession', mocks.wrapOpenSession],
      ['selectSession', mocks.wrapSelectSession],
      ['showSession', mocks.wrapShowSession],
      ['launchNewSession', mocks.wrapLaunchNewSession],
      ['openRawTerminalSession', mocks.wrapOpenRawTerminalSession],
    ];
    for (const [name, wrap] of wrappers) {
      expect(PROJECT_WINDOW_RUN).toContain(name);
      const relay = must(wrap.mock.calls[0])[0]();
      api.runInMainWindow.mockReturnValue(`${name} done`);
      expect(relay(1, 'two')).toBe(`${name} done`);
      expect(api.runInMainWindow).toHaveBeenLastCalledWith(name, [1, 'two']);
    }
    // The Activity tab (activity/open-session.ts) and the Overview's widgets send these there themselves.
    expect(PROJECT_WINDOW_RUN.slice(-5)).toEqual(['openConversation', 'openStartedSession', 'restartSession', 'runSessionsAction', 'goToMapTarget']);
  });
});

describe('a start the main window could not do for a project window', () => {
  test('is heard at once: the row of its terminal stops running and the reason is shown (the main window says it)', () => {
    history.replaceState(null, '', '/?projectWindow=p1&tab=plan');
    installProjectWindow();
    expect(api.onRelayedStartFailed).toHaveBeenCalledTimes(1);
    const heard = must(api.onRelayedStartFailed.mock.calls[0])[0];
    expect(mocks.startFailedElsewhere).not.toHaveBeenCalled();
    heard('t1', 'no shell');
    expect(mocks.startFailedElsewhere).toHaveBeenCalledWith('t1', 'no shell');
  });

  test('is not listened for in the main window, which ran the start itself', () => {
    installProjectWindow();
    expect(api.onRelayedStartFailed).not.toHaveBeenCalled();
  });
});

describe('switchProjectWindowTab', () => {
  beforeEach(() => {
    history.replaceState(null, '', '/?projectWindow=p1&tab=plan');
  });

  test('moves the window to the tab, keeps it in the address and draws the page', async () => {
    const info = windowOf();
    api.switchProjectWindowTab.mockResolvedValue({ switched: true });
    await switchProjectWindowTab(project, 'todos');
    expect(api.switchProjectWindowTab).toHaveBeenCalledWith('todos');
    expect(info.tab).toBe('todos');
    expect(location.search).toContain('tab=todos');
    expect(call.setProjectTab).toHaveBeenCalledWith(project, 'todos');
    expect(own.renderOverview).toHaveBeenCalledTimes(1);
  });

  test('still moves when the address cannot be changed', async () => {
    const info = windowOf();
    api.switchProjectWindowTab.mockResolvedValue({ switched: true });
    vi.spyOn(history, 'replaceState').mockImplementation(() => {
      throw new Error('denied');
    });
    await switchProjectWindowTab(project, 'files');
    expect(info.tab).toBe('files');
    expect(own.renderOverview).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['there is no window', () => undefined, 'todos'],
    ['it is the tab it shows', () => windowOf(), 'plan'],
    ['the tab has no label', () => windowOf(), 'session'],
  ])('does nothing when %s', async (_name, setUp, tab) => {
    setUp();
    await switchProjectWindowTab(project, tab);
    expect(api.switchProjectWindowTab).not.toHaveBeenCalled();
  });

  test.each([
    [true, 1],
    [false, 0],
  ])('an Overview with changes that are not saved is asked about first: left (%s), the window moves', async (isLeft, moves) => {
    windowOf({ tab: 'overview' });
    mocks.isOverviewUnsaved.mockReturnValue(true);
    mocks.leaveOverview.mockResolvedValue(isLeft);
    api.switchProjectWindowTab.mockResolvedValue({ switched: true });
    await switchProjectWindowTab(project, 'todos');
    expect(mocks.leaveOverview).toHaveBeenCalledTimes(1);
    expect(api.switchProjectWindowTab).toHaveBeenCalledTimes(moves);
    expect(own.renderOverview).toHaveBeenCalledTimes(moves);
  });

  test.each([
    [
      'main refuses',
      () => {
        api.switchProjectWindowTab.mockResolvedValue({ switched: false });
      },
    ],
    [
      'main answers nothing',
      () => {
        api.switchProjectWindowTab.mockResolvedValue(null);
      },
    ],
    [
      'the call throws',
      () => {
        api.switchProjectWindowTab.mockRejectedValue(new Error('gone'));
      },
    ],
  ])('stays on its tab when %s', async (_name, answer) => {
    const info = windowOf();
    answer();
    await switchProjectWindowTab(project, 'todos');
    expect(info.tab).toBe('plan');
    expect(own.renderOverview).not.toHaveBeenCalled();
  });
});

describe('openProjectTabWindow', () => {
  test('opens a tab in a window, and the Files tab leaves the view of this page first', async () => {
    api.openProjectWindow.mockResolvedValue('opened');
    expect(await openProjectTabWindow(project, 'plan')).toBe('opened');
    expect(maybe.leaveFilesViewForWindow).not.toHaveBeenCalled();
    await openProjectTabWindow(project, 'files');
    expect(maybe.leaveFilesViewForWindow).toHaveBeenCalledWith(project);
    expect(api.openProjectWindow).toHaveBeenLastCalledWith('p1', 'files');
  });

  test('a page that cannot leave the Files view opens the window all the same', async () => {
    Reflect.set(maybe, 'leaveFilesViewForWindow', undefined);
    await openProjectTabWindow(project, 'files');
    expect(api.openProjectWindow).toHaveBeenCalledWith('p1', 'files');
    Reflect.deleteProperty(maybe, 'leaveFilesViewForWindow');
  });
});

describe('the Git windows', () => {
  test('a Compare window draws the comparison of its commits, with empty labels and subjects when it has none', () => {
    const body = document.createElement('div');
    windowOf({ compare: { repo: '/demo/repo', hashes: ['a'], labels: ['A'], subjects: ['s'] } });
    renderGitCompareWindow(project, body);
    expect(call.gitGraphRenderCompareView).toHaveBeenLastCalledWith(body, { projectId: 'p1', repoPath: '/demo/repo', hashes: ['a'], labels: ['A'], subjects: ['s'] });
    windowOf({ compare: { repo: '/demo/repo', hashes: ['a'] } });
    renderGitCompareWindow(project, body);
    expect(call.gitGraphRenderCompareView).toHaveBeenLastCalledWith(body, { projectId: 'p1', repoPath: '/demo/repo', hashes: ['a'], labels: [], subjects: [] });
  });

  test('a Changes window draws the uncommitted changes of its repository in a host of its own', () => {
    const body = document.createElement('div');
    body.append(document.createElement('span'));
    windowOf({ changes: { repo: '/demo/repo' } });
    renderGitChangesWindow(project, body);
    const host = first(body, 'div');
    expect(body.children).toHaveLength(1);
    expect(call.renderProjectGitTab).toHaveBeenCalledWith(project, host, { repoPath: '/demo/repo' });
    expect(host.classList.contains('git-changes-window')).toBe(true);
  });

  test('a file window draws its file of the Git History', () => {
    const body = document.createElement('div');
    const file = { repo: '/demo/repo', path: 'a.ts' };
    windowOf({ file });
    renderGitFileWindow(project, body);
    expect(call.gitGraphRenderFileWindow).toHaveBeenCalledWith(body, 'p1', file);
  });
});

describe('showProjectWindow', () => {
  function placeholder(): HTMLElement {
    const element = document.createElement('div');
    element.id = 'placeholder';
    element.style.display = 'none';
    element.innerHTML = '<p>Pick a project</p>';
    document.body.replaceChildren(element);
    return element;
  }

  test("the map's own window shows no project until something is opened beside the map, and is ready for it", () => {
    placeholder();
    history.replaceState(null, '', '/?projectWindow=*&tab=map');
    windowOf({ projectId: '*', tab: 'map' });
    showProjectWindow();
    expect(document.title).toBe('Session map');
    expect(api.tabWindowReady).toHaveBeenCalledTimes(1);
    expect(call.findTreeProject).not.toHaveBeenCalled();
    expect(own.showProjectOverview).not.toHaveBeenCalled();
  });

  test('says so when the project is not in Axiboard any more', () => {
    const element = placeholder();
    windowOf();
    call.findTreeProject.mockReturnValue(null);
    showProjectWindow();
    expect(app.activeTab).toBe('projects');
    expect(first(element, 'p').textContent).toBe('This project is not in Axiboard any more.');
    expect(document.title).toBe('Project not found');
    expect(element.style.display).toBe('');
    expect(call.setProjectTab).not.toHaveBeenCalled();
    // What another window asked of this one waits in main for this, even when there is nothing to show.
    expect(api.tabWindowReady).toHaveBeenCalledTimes(1);
  });

  test('shows the project on its tab, through the Files view of the main page', () => {
    placeholder();
    windowOf({ tab: 'git' });
    call.findTreeProject.mockReturnValue(project);
    const drawn: Array<[ShellProject, () => void]> = [];
    call.drawWithFilesViewFromMain.mockImplementation((shown: ShellProject, draw: () => void) => {
      drawn.push([shown, draw]);
    });
    showProjectWindow();
    expect(call.findTreeProject).toHaveBeenCalledWith('p1');
    expect(mocks.ui.selectedProjectId).toBe('p1');
    expect(call.setProjectTab).toHaveBeenCalledWith(project, 'git');
    const [shown, draw] = must(drawn[0]);
    expect(shown).toBe(project);
    expect(api.tabWindowReady).toHaveBeenCalledTimes(1);
    draw();
    expect(own.showProjectOverview).toHaveBeenCalledTimes(1);
  });

  test('a tab the window does not know is the Overview, and a placeholder with no note is left as it is', () => {
    const element = placeholder();
    element.replaceChildren();
    windowOf({ tab: 'session' });
    call.findTreeProject.mockReturnValue(project);
    showProjectWindow();
    expect(call.setProjectTab).toHaveBeenCalledWith(project, 'overview');
    expect(element.textContent).toBe('');
  });
});

describe('showProjectHere', () => {
  beforeEach(() => {
    windowSession.set(null);
    history.replaceState(null, '', '/?projectWindow=*&tab=map');
  });

  test("the map's own window moves to any project and tab, and to one of its sessions, and keeps its address", async () => {
    const info = windowOf({ projectId: '*', tab: 'map' });
    await showProjectHere(project, 'sessions', 's1');
    expect(info).toMatchObject({ projectId: 'p1', tab: 'sessions' });
    expect(windowSession.get()).toBe('s1');
    expect(mocks.ui.selectedProjectId).toBe('p1');
    expect(call.setProjectTab).toHaveBeenCalledWith(project, 'sessions');
    expect(own.showProjectOverview).toHaveBeenCalledTimes(1);
    await showProjectHere(project, 'sessions', 's2');
    expect(windowSession.get()).toBe('s2');
    expect(own.showProjectOverview).toHaveBeenCalledTimes(1);
    // A tab chosen there is drawn in it: main keeps the window as the map's.
    await switchProjectWindowTab(project, 'plan');
    expect(info.tab).toBe('plan');
    expect(api.switchProjectWindowTab).not.toHaveBeenCalled();
    expect(location.search).toBe('?projectWindow=*&tab=map');
  });

  test('an Overview with changes that are not saved is asked about first, and the main window has no such page', async () => {
    const info = windowOf({ projectId: 'p2', tab: 'overview' });
    mocks.isOverviewUnsaved.mockReturnValue(true);
    mocks.leaveOverview.mockResolvedValue(false);
    await showProjectHere(project, 'files');
    expect(info.projectId).toBe('p2');
    mocks.leaveOverview.mockResolvedValue(true);
    await showProjectHere(project, 'files');
    expect(info).toMatchObject({ projectId: 'p1', tab: 'files' });
    setProjectWindowInfo(null);
    call.setProjectTab.mockClear();
    await showProjectHere(project, 'plan');
    expect(call.setProjectTab).not.toHaveBeenCalled();
  });

  test('only the address of the map makes a window the map’s', () => {
    expect(isMapOwnWindow()).toBe(true);
    history.replaceState(null, '', '/?projectWindow=p1&tab=map');
    expect(isMapOwnWindow()).toBe(false);
  });
});
