// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main area's routing (routing.ts), second half: the patch of a session change, the session hooks, entering the working layout,
// the header height and the tabs. The page's calls (shell-page.ts, shell-calls.ts) are spies; the DOM and the shell's `app` are real.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { callsOf, byId, first } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return {
    call: spyBag('hideAllViewers', 'projectForSession', 'projectNavigation', 'projectTab', 'projectTabSession', 'refreshProjectDrawers', 'rememberProjectOverview', 'rememberProjectSession', 'runningTasksFor', 'saveProjectsUi', 'selectedProject', 'setProjectTab', 'showTabSession', 'updateProjectHeaderStatus'),
    maybe: spyBag('applyWorktreeSessionCounts', 'projectGitView', 'projectHasOpenSessions', 'sessionsTabMode', 'setSessionsTabMode', 'showProjectCards', 'showProjectChat', 'showProjectTerminal', 'syncSessionsBar'),
    own: spyBag('buildTrackCard', 'cardSessionKey', 'enterWorking', 'leaveWorking', 'renderOverview', 'sessionsOfTrack', 'showProjectOverview', 'syncWorkingHeaderHeight'),
    state: spyBag('activeTaskView'),
  };
});
const mocks = vi.hoisted(() => ({
  commit: vi.fn(),
  redraw: vi.fn(),
  ui: { working: false, selectedProjectId: null as string | null, trackByProject: {} },
  sessions: new Map<string, unknown>(),
}));

vi.mock('./shell-page', () => ({ call: bags.call, maybe: bags.maybe, state: bags.state }));
vi.mock('./shell-calls', () => ({ own: bags.own }));
vi.mock('../projects/list-render', () => ({ commitListModel: mocks.commit }));
vi.mock('./TrackCard', () => ({ redrawTrackCard: mocks.redraw }));
vi.mock('./shell-state', async (original) => ({ ...(await original<object>()), ui: () => mocks.ui }));
vi.mock('../../app/shell/state', async (original) => ({ ...(await original<object>()), sessionMap: () => mocks.sessions }));

import { app, openSessions } from '../../app/shell/state';
import { applySessionStatus, enterWorking, leaveWorking, observeProjectViewer, onMessagesShown, onSessionShown, onTaskLogShown, showProjectOverview, showProjectTab, syncWorkingHeaderHeight, workingHeaderHeight } from './routing';
import type { ShellProject, ShellSession, ShellTrack } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const project = partly<ShellProject>({ id: 'p1', tracks: [partly<ShellTrack>({ id: 't1' })] });
const other = partly<ShellProject>({ id: 'p2' });
const session = partly<ShellSession>({ sessionId: 's1', trackId: 't1' });
const { call, maybe, own, state } = bags;

let viewer: HTMLElement;
let main: HTMLElement;

function div(id: string, display = ''): HTMLElement {
  const element = document.createElement('div');
  element.id = id;
  element.style.display = display;
  document.body.append(element);
  return element;
}

/** Runs requestAnimationFrame callbacks at once and counts the `resize` events. */
function resizes(): { count: () => number } {
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    callback(0);
    return 0;
  });
  let count = 0;
  window.addEventListener('resize', () => {
    count += 1;
  });
  return { count: () => count };
}

beforeEach(() => {
  vi.resetAllMocks();
  document.body.replaceChildren();
  main = div('main');
  viewer = div('project-viewer', 'flex');
  div('placeholder', 'none');
  div('jsonl-viewer', 'none');
  div('terminal-area');
  mocks.ui.working = false;
  mocks.ui.selectedProjectId = null;
  mocks.ui.trackByProject = {};
  mocks.sessions.clear();
  openSessions.clear();
  app.activeTab = 'projects';
  app.gridViewActive = false;
  app.activeSessionId = null;
  state.activeTaskView.mockReturnValue(null);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('applySessionStatus', () => {
  function card(key: string, sessionKey: string): HTMLElement {
    const element = document.createElement('div');
    element.className = 'tcard';
    element.dataset.trackKey = key;
    element.dataset.sessionKey = sessionKey;
    viewer.append(element);
    return element;
  }

  test('a page without a viewer is left alone', () => {
    viewer.remove();
    applySessionStatus(project);
    expect(call.updateProjectHeaderStatus).not.toHaveBeenCalled();
  });

  test('the header status is patched and the task badge shows the running tasks', () => {
    viewer.innerHTML = '<div id="ws-tasks"><span class="project-task-count" style="display: none"></span></div>';
    call.projectTab.mockReturnValue('plan');
    call.runningTasksFor.mockReturnValue(3);
    applySessionStatus(project);
    const badge = first(viewer, '.project-task-count');
    expect(call.updateProjectHeaderStatus).toHaveBeenCalledWith(project);
    expect(badge.textContent).toBe('3');
    expect(badge.style.display).toBe('');
    call.runningTasksFor.mockReturnValue(0);
    applySessionStatus(project);
    expect(badge.textContent).toBe('');
    expect(badge.style.display).toBe('none');
  });

  test('the Worktrees view counts its sessions, and only on the Git tab', () => {
    call.projectTab.mockReturnValue('git');
    maybe.projectGitView.mockReturnValue('worktrees');
    applySessionStatus(project);
    expect(maybe.applyWorktreeSessionCounts).toHaveBeenCalledWith(project);
    maybe.applyWorktreeSessionCounts.mockClear();
    maybe.projectGitView.mockReturnValue('graph');
    applySessionStatus(project);
    call.projectTab.mockReturnValue('plan');
    maybe.projectGitView.mockReturnValue('worktrees');
    applySessionStatus(project);
    expect(maybe.applyWorktreeSessionCounts).not.toHaveBeenCalled();
  });

  test("the Mercurial tab's Worktrees view counts them too, under the scoped id", () => {
    call.projectTab.mockReturnValue('hg');
    maybe.projectGitView.mockReturnValue('worktrees');
    applySessionStatus(project);
    const shown = { ...project, id: `hg:${project.id}` };
    expect(maybe.projectGitView).toHaveBeenLastCalledWith(shown);
    expect(maybe.applyWorktreeSessionCounts).toHaveBeenCalledWith(shown);
  });

  test('a track card whose sessions moved is drawn again in place, or replaced when it stands alone', () => {
    call.projectTab.mockReturnValue('overview');
    const moved = card('t1', 'old');
    const standalone = card('general', 'old');
    const fresh = document.createElement('div');
    own.cardSessionKey.mockReturnValue('new');
    own.buildTrackCard.mockReturnValue(fresh);
    mocks.redraw.mockImplementation((element: Element) => element === moved);
    applySessionStatus(project);
    expect(own.sessionsOfTrack).toHaveBeenCalledWith(project, 't1');
    // With the project as it is now: the card may hold an older one.
    expect(callsOf(mocks.redraw)).toEqual([
      [moved, { project, track: { id: 't1' } }],
      [standalone, { project, track: null }],
    ]);
    expect(own.buildTrackCard).toHaveBeenCalledTimes(1);
    expect(own.buildTrackCard).toHaveBeenCalledWith(project, null);
    expect(standalone.isConnected).toBe(false);
    expect(viewer.contains(fresh)).toBe(true);
  });

  test('a card of a track the project does not have, or one whose sessions did not move, is skipped', () => {
    call.projectTab.mockReturnValue('overview');
    card('gone', 'old');
    card('t1', 'same');
    own.cardSessionKey.mockReturnValue('same');
    applySessionStatus(project);
    expect(mocks.redraw).not.toHaveBeenCalled();
    expect(own.sessionsOfTrack).toHaveBeenCalledTimes(1);
  });

  test('a project with no tracks list has no track to match but the general one', () => {
    call.projectTab.mockReturnValue('overview');
    card('t1', 'old');
    own.cardSessionKey.mockReturnValue('new');
    applySessionStatus(other);
    expect(mocks.redraw).not.toHaveBeenCalled();
  });

  test('the other tabs do not care about the sessions', () => {
    call.projectTab.mockReturnValue('plan');
    card('t1', 'old');
    applySessionStatus(project);
    expect(own.cardSessionKey).not.toHaveBeenCalled();
  });
});

describe('the hooks of a session, its messages and a task log', () => {
  test('onSessionShown opens the project of the session, or leaves the working layout', () => {
    mocks.sessions.set('s1', session);
    call.projectForSession.mockReturnValue({ project });
    onSessionShown('s1');
    expect(own.enterWorking).toHaveBeenCalledWith(project, session);
    app.activeTab = 'sessions';
    onSessionShown('s1');
    expect(own.enterWorking).toHaveBeenCalledTimes(2);
    call.projectForSession.mockReturnValue(null);
    onSessionShown('s1');
    expect(own.leaveWorking).toHaveBeenCalledTimes(1);
    app.gridViewActive = true;
    onSessionShown('s1');
    expect(own.leaveWorking).toHaveBeenCalledTimes(2);
    app.activeTab = 'plans';
    onSessionShown('s1');
    expect(own.leaveWorking).toHaveBeenCalledTimes(2);
  });

  test('onMessagesShown opens the project of the session on the Projects and Sessions tabs only', () => {
    call.projectForSession.mockReturnValue({ project });
    onMessagesShown(session);
    expect(own.enterWorking).toHaveBeenCalledWith(project, session);
    call.projectForSession.mockReturnValue(null);
    onMessagesShown(session);
    app.activeTab = 'plans';
    onMessagesShown(session);
    expect(own.enterWorking).toHaveBeenCalledTimes(1);
  });

  test('onTaskLogShown opens the selected project with no session, on the Projects tab only', () => {
    call.selectedProject.mockReturnValue(project);
    onTaskLogShown();
    expect(own.enterWorking).toHaveBeenCalledWith(project, null);
    call.selectedProject.mockReturnValue(null);
    onTaskLogShown();
    app.activeTab = 'sessions';
    call.selectedProject.mockReturnValue(project);
    onTaskLogShown();
    expect(own.enterWorking).toHaveBeenCalledTimes(1);
  });
});

describe('enterWorking', () => {
  test('a session of another project selects the project, remembers the session and opens the terminal', () => {
    const resized = resizes();
    enterWorking(project, session);
    expect(mocks.ui.selectedProjectId).toBe('p1');
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.ui.trackByProject).toEqual({ p1: 't1' });
    expect(call.rememberProjectSession).toHaveBeenCalledWith(project, 's1');
    expect(maybe.setSessionsTabMode).toHaveBeenCalledWith(project, 'terminal');
    expect(call.saveProjectsUi).toHaveBeenCalledTimes(1);
    expect(mocks.ui.working).toBe(true);
    expect(main.classList.contains('project-working')).toBe(true);
    expect(viewer.style.display).toBe('flex');
    expect(own.renderOverview).toHaveBeenCalledTimes(1);
    expect(own.syncWorkingHeaderHeight).toHaveBeenCalledTimes(1);
    expect(call.refreshProjectDrawers).toHaveBeenCalledTimes(1);
    expect(maybe.syncSessionsBar).toHaveBeenCalledTimes(1);
    expect(resized.count()).toBe(1);
  });

  test('the selected project, a session of no track and a tab left in Chat change less', () => {
    const resized = resizes();
    mocks.ui.selectedProjectId = 'p1';
    mocks.ui.working = true;
    maybe.sessionsTabMode.mockReturnValue('chat');
    enterWorking(project, { sessionId: 's2' });
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(mocks.ui.trackByProject).toEqual({ p1: 'general' });
    expect(maybe.setSessionsTabMode).not.toHaveBeenCalled();
    expect(resized.count()).toBe(0);
  });

  test('a task log has no session: the project is left on its Session tab, and a page with no viewer is not drawn', () => {
    const navigation = { tab: 'overview' };
    call.projectNavigation.mockReturnValue(navigation);
    viewer.remove();
    enterWorking(project, null);
    expect(navigation.tab).toBe('session');
    expect(own.renderOverview).not.toHaveBeenCalled();
    expect(call.rememberProjectSession).not.toHaveBeenCalled();
  });
});

describe('the header height', () => {
  function measured(height: number): void {
    vi.spyOn(viewer, 'getBoundingClientRect').mockReturnValue(partly<DOMRect>({ height }));
  }

  test('is kept for the others to read and write', () => {
    workingHeaderHeight.set(12);
    expect(workingHeaderHeight.get()).toBe(12);
    workingHeaderHeight.set(0);
  });

  test('is measured only while the layout is working and the page shows', () => {
    measured(80);
    expect(syncWorkingHeaderHeight()).toBe(false);
    mocks.ui.working = true;
    viewer.style.display = 'none';
    expect(syncWorkingHeaderHeight()).toBe(false);
    viewer.remove();
    expect(syncWorkingHeaderHeight()).toBe(false);
  });

  test('a new height is set on the main area once, and an unchanged or empty one is not', () => {
    mocks.ui.working = true;
    measured(0);
    expect(syncWorkingHeaderHeight()).toBe(false);
    measured(80.4);
    expect(syncWorkingHeaderHeight()).toBe(true);
    expect(workingHeaderHeight.get()).toBe(80);
    expect(main.style.getPropertyValue('--ws-head-h')).toBe('80px');
    expect(syncWorkingHeaderHeight()).toBe(false);
    workingHeaderHeight.set(0);
  });
});

describe('observeProjectViewer', () => {
  test('refits the terminal when the header changes size', () => {
    let notify = (): void => undefined;
    const observe = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          notify = callback;
        }
        observe = observe;
      },
    );
    const resized = resizes();
    observeProjectViewer();
    expect(observe).toHaveBeenCalledWith(viewer);
    own.syncWorkingHeaderHeight.mockReturnValue(true);
    notify();
    expect(resized.count()).toBe(1);
    own.syncWorkingHeaderHeight.mockReturnValue(false);
    notify();
    expect(resized.count()).toBe(1);
  });

  test('does nothing without ResizeObserver or without the viewer', () => {
    observeProjectViewer();
    const observe = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = observe;
      },
    );
    viewer.remove();
    observeProjectViewer();
    expect(observe).not.toHaveBeenCalled();
  });

  test('waits for the page while it loads', () => {
    const observe = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = observe;
      },
    );
    viewer.remove();
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    observeProjectViewer();
    expect(observe).not.toHaveBeenCalled();
    document.body.append(viewer);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(observe).toHaveBeenCalledWith(viewer);
  });
});

describe('leaveWorking', () => {
  test('does nothing while the layout is not working', () => {
    leaveWorking();
    expect(maybe.syncSessionsBar).not.toHaveBeenCalled();
  });

  test('leaves the layout, updates the bar and refits', () => {
    const resized = resizes();
    mocks.ui.working = true;
    main.classList.add('project-working');
    leaveWorking();
    expect(mocks.ui.working).toBe(false);
    expect(main.classList.contains('project-working')).toBe(false);
    expect(maybe.syncSessionsBar).toHaveBeenCalledTimes(1);
    expect(resized.count()).toBe(1);
  });
});

describe('showProjectTab', () => {
  test('the Session tab left on Cards shows them', () => {
    maybe.sessionsTabMode.mockReturnValue('cards');
    showProjectTab(project, 'session');
    expect(maybe.showProjectCards).toHaveBeenCalledWith(project);
    expect(call.setProjectTab).not.toHaveBeenCalled();
  });

  test('the Session tab with no session but open ones shows Chat or the Terminal, as it was left', () => {
    maybe.projectHasOpenSessions.mockReturnValue(true);
    maybe.sessionsTabMode.mockReturnValue('chat');
    showProjectTab(project, 'session');
    expect(maybe.showProjectChat).toHaveBeenCalledWith(project);
    maybe.sessionsTabMode.mockReturnValue('terminal');
    showProjectTab(project, 'session');
    expect(maybe.showProjectTerminal).toHaveBeenCalledWith(project);
  });

  test('the Session tab brings back the session it remembers', () => {
    call.projectTabSession.mockReturnValue(session);
    maybe.sessionsTabMode.mockReturnValue('terminal');
    showProjectTab(project, 'session');
    expect(call.showTabSession).toHaveBeenCalledWith(session);
    Reflect.set(maybe, 'sessionsTabMode', undefined);
    call.showTabSession.mockClear();
    showProjectTab(project, 'session');
    expect(call.showTabSession).toHaveBeenCalledWith(session);
    Reflect.deleteProperty(maybe, 'sessionsTabMode');
  });

  test('the Session tab of a task log stays; with nothing behind it, it falls back to the Overview', () => {
    maybe.sessionsTabMode.mockReturnValue('terminal');
    maybe.projectHasOpenSessions.mockReturnValue(false);
    call.projectTabSession.mockReturnValue(null);
    mocks.ui.working = true;
    showProjectTab(project, 'session');
    expect(call.setProjectTab).not.toHaveBeenCalled();
    mocks.ui.working = false;
    showProjectTab(project, 'session');
    expect(call.setProjectTab).toHaveBeenCalledWith(project, 'overview');
    expect(own.renderOverview).toHaveBeenCalledTimes(1);
  });

  test('another tab is drawn in place, or the Overview opens when the page is not on screen', () => {
    showProjectTab(project, 'plan');
    expect(call.setProjectTab).toHaveBeenCalledWith(project, 'plan');
    expect(own.renderOverview).toHaveBeenCalledTimes(1);
    mocks.ui.working = true;
    showProjectTab(project, 'plan');
    expect(own.showProjectOverview).toHaveBeenCalledTimes(1);
    mocks.ui.working = false;
    viewer.style.display = 'none';
    showProjectTab(project, 'plan');
    viewer.remove();
    showProjectTab(project, 'plan');
    expect(own.showProjectOverview).toHaveBeenCalledTimes(3);
  });
});

describe('showProjectOverview', () => {
  test('does nothing with no project selected', () => {
    call.selectedProject.mockReturnValue(null);
    showProjectOverview();
    expect(call.rememberProjectOverview).not.toHaveBeenCalled();
  });

  test('remembers the Overview, clears the other viewers and draws the page', () => {
    call.selectedProject.mockReturnValue(project);
    viewer.style.display = 'none';
    const active = document.createElement('div');
    active.className = 'session-item active';
    document.body.append(active);
    showProjectOverview();
    expect(call.rememberProjectOverview).toHaveBeenCalledWith(project);
    expect(own.leaveWorking).toHaveBeenCalledTimes(1);
    expect(call.hideAllViewers).toHaveBeenCalledTimes(1);
    expect(byId('terminal-area').style.display).toBe('none');
    expect(byId('placeholder').style.display).toBe('none');
    expect(active.classList.contains('active')).toBe(false);
    expect(viewer.style.display).toBe('flex');
    expect(own.renderOverview).toHaveBeenCalledTimes(1);
  });
});
