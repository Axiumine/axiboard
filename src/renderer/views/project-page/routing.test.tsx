// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main area's routing (routing.ts) half: which project view shows, the refresh, the terminal kept visible. The page's
// calls (shell-page.ts, shell-calls.ts) are spies; the DOM and the shell's `app` are real.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { byId } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return {
    call: spyBag('fitAndScroll', 'hideAllViewers', 'projectForSession', 'projectNavigation', 'projectTabSession', 'renderProjectList', 'selectedProject', 'showTabSession', 'updateProjectStatusDots'),
    maybe: spyBag('closeSessionOverview', 'isSessionOverviewOpen', 'overviewProjectScope', 'sessionsTabMode', 'showProjectCards'),
    own: spyBag('applySessionStatus', 'editingInPage', 'ensureWorkingTerminalVisible', 'leaveWorking', 'renderOverview', 'showProjectOverview', 'showRememberedProjectView'),
    state: spyBag('activeTaskView'),
  };
});
const mocks = vi.hoisted(() => ({
  commit: vi.fn(),
  redraw: vi.fn(),
  followVisit: vi.fn(),
  ui: { working: false, selectedProjectId: null as string | null, trackByProject: {} },
  sessions: new Map<string, unknown>(),
}));

vi.mock('./shell-page', () => ({ call: bags.call, maybe: bags.maybe, state: bags.state }));
vi.mock('./shell-calls', () => ({ own: bags.own }));
vi.mock('../projects/list-render', () => ({ commitListModel: mocks.commit }));
vi.mock('./TrackCard', () => ({ redrawTrackCard: mocks.redraw }));
vi.mock('./project-visit', () => ({ followVisit: mocks.followVisit }));
vi.mock('./shell-state', async (original) => ({ ...(await original<object>()), ui: () => mocks.ui }));
vi.mock('../../app/shell/state', async (original) => ({ ...(await original<object>()), sessionMap: () => mocks.sessions }));

import { app, openSessions } from '../../app/shell/state';
import { editingInPage, ensureWorkingTerminalVisible, hideProjectChrome, leaveProjectViews, refreshProjectViews, showProjectHome, showRememberedProjectView } from './routing';
import type { ShellProject, ShellSession, ShellTrack } from './shell-state';
import { partly } from '../../../../testing/stand-in';
import type { TerminalEntry } from '../../terminal/terminal-manager';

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

describe('hideProjectChrome, showProjectHome and leaveProjectViews', () => {
  test('hideProjectChrome closes the Overview, hides the page and leaves the working layout', () => {
    hideProjectChrome();
    expect(maybe.closeSessionOverview).toHaveBeenCalledWith('page');
    expect(viewer.style.display).toBe('none');
    expect(own.leaveWorking).toHaveBeenCalledTimes(1);
  });

  test('a page without a project viewer still leaves the working layout', () => {
    viewer.remove();
    leaveProjectViews();
    hideProjectChrome();
    expect(own.leaveWorking).toHaveBeenCalledTimes(2);
    // Each may be the end of a visit to a project (project-visit.ts).
    expect(mocks.followVisit).toHaveBeenCalledTimes(2);
  });

  test('leaveProjectViews closes the Cards only while an Overview has a project scope', () => {
    maybe.overviewProjectScope.mockReturnValue({ id: 'p1' });
    leaveProjectViews();
    expect(maybe.closeSessionOverview).toHaveBeenCalledWith('page');
    expect(viewer.style.display).toBe('none');
    maybe.closeSessionOverview.mockClear();
    maybe.overviewProjectScope.mockReturnValue(null);
    leaveProjectViews();
    expect(maybe.closeSessionOverview).not.toHaveBeenCalled();
  });

  test('showProjectHome shows the remembered view', () => {
    showProjectHome();
    expect(own.showRememberedProjectView).toHaveBeenCalledTimes(1);
  });
});

describe('showRememberedProjectView', () => {
  test('with no project selected it hides the viewers and shows the placeholder', () => {
    call.selectedProject.mockReturnValue(null);
    showRememberedProjectView();
    expect(call.hideAllViewers).toHaveBeenCalledTimes(1);
    expect(byId('placeholder').style.display).toBe('');
  });

  test('a project left on its Cards shows them', () => {
    call.selectedProject.mockReturnValue(project);
    call.projectNavigation.mockReturnValue({ tab: 'session' });
    maybe.sessionsTabMode.mockReturnValue('cards');
    showRememberedProjectView();
    expect(maybe.showProjectCards).toHaveBeenCalledWith(project);
    expect(own.showProjectOverview).not.toHaveBeenCalled();
  });

  test('a project left on a session brings the session back, with or without the Sessions tab', () => {
    call.selectedProject.mockReturnValue(project);
    call.projectNavigation.mockReturnValue({ tab: 'session' });
    call.projectTabSession.mockReturnValue(session);
    maybe.sessionsTabMode.mockReturnValue('terminal');
    showRememberedProjectView();
    expect(call.showTabSession).toHaveBeenCalledWith(session);
    call.showTabSession.mockClear();
    Reflect.set(maybe, 'sessionsTabMode', undefined);
    showRememberedProjectView();
    expect(call.showTabSession).toHaveBeenCalledWith(session);
    Reflect.deleteProperty(maybe, 'sessionsTabMode');
  });

  test('a project on another tab, in the grid, or with no session to show, shows its Overview', () => {
    call.selectedProject.mockReturnValue(project);
    call.projectNavigation.mockReturnValue({ tab: 'plan' });
    showRememberedProjectView();
    expect(own.showProjectOverview).toHaveBeenCalledTimes(1);
    call.projectNavigation.mockReturnValue({ tab: 'session' });
    app.gridViewActive = true;
    showRememberedProjectView();
    expect(own.showProjectOverview).toHaveBeenCalledTimes(2);
    expect(call.projectTabSession).not.toHaveBeenCalled();
    app.gridViewActive = false;
    call.projectTabSession.mockReturnValue(null);
    showRememberedProjectView();
    expect(own.showProjectOverview).toHaveBeenCalledTimes(3);
  });
});

describe('refreshProjectViews', () => {
  test('outside the Projects and Sessions tabs it only redraws the list', () => {
    app.activeTab = 'plans';
    refreshProjectViews();
    expect(call.renderProjectList).toHaveBeenCalledTimes(1);
    expect(call.updateProjectStatusDots).not.toHaveBeenCalled();
  });

  test('a working layout draws the page again, or patches it when only the sessions moved', () => {
    mocks.ui.working = true;
    app.activeSessionId = 's1';
    mocks.sessions.set('s1', session);
    call.projectForSession.mockReturnValue({ project });
    refreshProjectViews();
    expect(call.projectForSession).toHaveBeenCalledWith(session);
    expect(own.renderOverview).toHaveBeenCalledTimes(1);
    expect(own.ensureWorkingTerminalVisible).toHaveBeenCalledWith(project);
    refreshProjectViews({ reason: 'sessions' });
    expect(own.applySessionStatus).toHaveBeenCalledWith(project);
    expect(call.updateProjectStatusDots).toHaveBeenCalledTimes(2);
  });

  test('a working layout with no session falls back to the selected project, or leaves the layout', () => {
    mocks.ui.working = true;
    app.activeTab = 'sessions';
    call.projectForSession.mockReturnValue(null);
    call.selectedProject.mockReturnValue(project);
    refreshProjectViews();
    expect(call.projectForSession).toHaveBeenCalledWith(null);
    expect(own.ensureWorkingTerminalVisible).toHaveBeenCalledWith(project);
    call.selectedProject.mockReturnValue(null);
    refreshProjectViews();
    expect(own.leaveWorking).toHaveBeenCalledTimes(1);
  });

  test('a visible page of no project is hidden for the placeholder', () => {
    call.selectedProject.mockReturnValue(null);
    refreshProjectViews();
    expect(viewer.style.display).toBe('none');
    expect(byId('placeholder').style.display).toBe('');
    expect(mocks.followVisit).toHaveBeenCalledTimes(1);
  });

  test('a page with the user typing in it, or a sessions-only change, is patched in place', () => {
    call.selectedProject.mockReturnValue(project);
    refreshProjectViews({ reason: 'sessions' });
    expect(own.applySessionStatus).toHaveBeenCalledWith(project);
    own.editingInPage.mockReturnValue(true);
    refreshProjectViews();
    expect(own.applySessionStatus).toHaveBeenCalledTimes(2);
    expect(own.renderOverview).not.toHaveBeenCalled();
  });

  test('a real change draws the page again and gives the focus back to the field the user was in', () => {
    call.selectedProject.mockReturnValue(project);
    const field = document.createElement('input');
    field.id = 'note-field';
    viewer.append(field);
    field.focus();
    own.renderOverview.mockImplementation(() => {
      viewer.replaceChildren();
      const again = document.createElement('input');
      again.id = 'note-field';
      viewer.append(again);
    });
    refreshProjectViews();
    expect(document.activeElement).toBe(viewer.querySelector('#note-field'));
    expect(call.updateProjectStatusDots).toHaveBeenCalledTimes(1);
  });

  test('the focus stays where it is when the field is gone, kept, or outside the page', () => {
    call.selectedProject.mockReturnValue(project);
    const kept = document.createElement('input');
    kept.id = 'kept';
    viewer.append(kept);
    kept.focus();
    const focus = vi.spyOn(kept, 'focus');
    refreshProjectViews();
    expect(focus).not.toHaveBeenCalled();
    own.renderOverview.mockImplementation(() => viewer.replaceChildren());
    refreshProjectViews();
    expect(document.activeElement).toBe(document.body);
    const outside = document.createElement('input');
    outside.id = 'outside';
    document.body.append(outside);
    outside.focus();
    own.renderOverview.mockReset();
    refreshProjectViews();
    expect(document.activeElement).toBe(outside);
  });

  test('a hidden page is left alone', () => {
    viewer.style.display = 'none';
    refreshProjectViews();
    expect(own.renderOverview).not.toHaveBeenCalled();
    viewer.remove();
    refreshProjectViews();
    expect(call.updateProjectStatusDots).toHaveBeenCalledTimes(2);
  });
});

describe('ensureWorkingTerminalVisible', () => {
  function working(): HTMLElement {
    mocks.ui.working = true;
    app.activeSessionId = 's1';
    const element = document.createElement('div');
    element.className = 'terminal-container';
    document.body.append(element);
    openSessions.set('s1', partly<TerminalEntry>({ element }));
    call.projectNavigation.mockReturnValue({ tab: 'overview' });
    call.projectForSession.mockReturnValue({ project });
    return element;
  }

  test.each([
    [
      'no working layout',
      () => {
        mocks.ui.working = false;
      },
    ],
    [
      'the grid',
      () => {
        app.gridViewActive = true;
      },
    ],
    [
      'a task log on screen',
      () => {
        state.activeTaskView.mockReturnValue({});
      },
    ],
    [
      'no active session',
      () => {
        app.activeSessionId = null;
      },
    ],
    [
      'the Cards open',
      () => {
        maybe.isSessionOverviewOpen.mockReturnValue(true);
      },
    ],
    [
      'the transcript on screen',
      () => {
        byId('jsonl-viewer').style.display = '';
      },
    ],
    [
      'no terminal for the session',
      () => {
        openSessions.clear();
      },
    ],
    [
      'a session of another project',
      () => {
        call.projectForSession.mockReturnValue({ project: other });
      },
    ],
  ])('it repairs nothing with %s', (_name, change) => {
    working();
    change();
    ensureWorkingTerminalVisible(project);
    expect(call.fitAndScroll).not.toHaveBeenCalled();
    expect(main.classList.contains('project-working')).toBe(false);
  });

  test('a session of no project is left alone', () => {
    working();
    call.projectForSession.mockReturnValue(null);
    ensureWorkingTerminalVisible(project);
    expect(call.fitAndScroll).not.toHaveBeenCalled();
  });

  test('a session another project shows, but this one remembers, is repaired', () => {
    const element = working();
    call.projectForSession.mockReturnValue({ project: other });
    call.projectNavigation.mockReturnValue({ tab: 'session', sessionId: 's1' });
    ensureWorkingTerminalVisible(project);
    expect(call.fitAndScroll).toHaveBeenCalledWith(openSessions.get('s1'));
    expect(element.classList.contains('visible')).toBe(true);
  });

  test('a lost class, a hidden page, terminal area and header are all put back and the terminal refits', () => {
    const element = working();
    const stale = document.createElement('div');
    stale.className = 'terminal-container visible';
    document.body.append(stale);
    const header = div('terminal-header', 'none');
    viewer.style.display = 'none';
    byId('terminal-area').style.display = 'none';
    mocks.sessions.set('s1', session);
    ensureWorkingTerminalVisible(project);
    expect(main.classList.contains('project-working')).toBe(true);
    expect(viewer.style.display).toBe('flex');
    expect(own.renderOverview).toHaveBeenCalledTimes(1);
    expect(byId('terminal-area').style.display).toBe('');
    expect(stale.classList.contains('visible')).toBe(false);
    expect(element.classList.contains('visible')).toBe(true);
    expect(byId('placeholder').style.display).toBe('none');
    expect(header.style.display).toBe('');
    expect(call.fitAndScroll).toHaveBeenCalledTimes(1);
  });

  test('a layout that is whole refits only when asked to', () => {
    const element = working();
    main.classList.add('project-working');
    element.classList.add('visible');
    ensureWorkingTerminalVisible(project);
    expect(call.fitAndScroll).not.toHaveBeenCalled();
    ensureWorkingTerminalVisible(project, { refit: true });
    expect(call.fitAndScroll).toHaveBeenCalledTimes(1);
    expect(own.renderOverview).not.toHaveBeenCalled();
  });

  test('the session of the terminal entry stands in for one the shell does not know', () => {
    const element = working();
    main.classList.add('project-working');
    element.classList.add('visible');
    openSessions.set('s1', partly<TerminalEntry>({ element, session }));
    ensureWorkingTerminalVisible(project);
    expect(call.projectForSession).toHaveBeenCalledWith(session);
  });
});

describe('editingInPage', () => {
  test('is true only while a todo field of the page has the focus', () => {
    expect(editingInPage()).toBe(false);
    const field = document.createElement('input');
    viewer.append(field);
    field.focus();
    expect(editingInPage()).toBe(false);
    field.className = 'ws-todo-input';
    expect(editingInPage()).toBe(true);
    field.className = 'ws-todo-edit';
    expect(editingInPage()).toBe(true);
    const outside = document.createElement('input');
    outside.className = 'ws-todo-input';
    document.body.append(outside);
    outside.focus();
    expect(editingInPage()).toBe(false);
    viewer.remove();
    expect(editingInPage()).toBe(false);
  });
});
