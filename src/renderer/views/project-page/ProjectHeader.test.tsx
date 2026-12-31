// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The header of the project's page in the main window: the mark, name, status and the actions (Note, Tasks, schedules,
// New session, More), the folder chips with their add button, and the tab bar with the button of each tab that opens it
// in a window of its own. Each click reaches the page function that does the work.
import { fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { callsOf } from '../../../../testing/must';

const h = vi.hoisted(() => ({
  call: {
    markHtml: vi.fn((_project: unknown, size: number, extra?: string) => `<span class="mark m${size} ${extra ?? ''}"></span>`),
    projectStatusChip: vi.fn(() => '<span class="chip-status">idle</span>'),
    stateDot: vi.fn((state: string, extra: string) => `<span class="dot ${state} ${extra}"></span>`),
    taskPseudoProject: vi.fn(() => ({ projectPaths: ['/demo/alpha', '/demo/beta'] })),
    scheduleButtonHtml: vi.fn((_project: unknown, id: string) => `<button class="ws-btn" id="${id}">Schedules</button>`),
    showProjectScheduleMenu: vi.fn(),
    openProjectNote: vi.fn(),
    showTaskPopover: vi.fn(),
    showNewSessionMenu: vi.fn(),
    showContextMenu: vi.fn(),
    projectMenuItems: vi.fn((): unknown[] => [{ label: 'Rename' }]),
    attachFolderAsk: vi.fn(),
    sessionTitle: vi.fn((session: { title: string }) => session.title),
    sessionTabState: vi.fn(() => 'working'),
    projectTab: vi.fn(() => 'git'),
  },
  own: { openProjectTabWindow: vi.fn(), showProjectTab: vi.fn(), renderOverview: vi.fn() },
  afterOverview: vi.fn<(go: () => void, to?: object) => void>((go) => {
    go();
  }),
}));

vi.mock('./shell-page', () => ({ call: h.call }));
vi.mock('./shell-calls', () => ({ own: h.own }));
vi.mock('../overview/edit/leave', () => ({ afterOverview: h.afterOverview }));
vi.mock('./project-window', () => ({ PROJECT_WINDOW_TAB_LABELS: { overview: 'Overview', plan: 'Plan', todos: 'Todos', files: 'Files', git: 'Git', factory: 'Factory', activity: 'Activity', knowledge: 'Node Knowledge', env: 'Preload', queue: 'Queue', settings: 'Settings' } }));
vi.mock('./folder-git', () => ({ FolderChip: ({ folder }: { folder: { path: string } }) => <span className="stub-chip">{folder.path}</span> }));

import { ProjectHeader, TabGroup } from './ProjectHeader';
import { resetVcs } from './vcs-presence';
import type { ProjectHeaderProps } from './ProjectHeader';
import type { ShellProject, ShellSession } from './shell-state';
import { pick } from '../../../../testing/dom-query';
import { partly } from '../../../../testing/stand-in';

const project = partly<ShellProject>({
  id: 'p1',
  name: 'Alpha',
  root: '/demo/alpha',
  hasNote: true,
  folders: [
    { path: '/demo/alpha', mode: 'direct' },
    { path: '/demo/beta', mode: 'direct' },
  ],
});
const base = (over: Partial<ProjectHeaderProps> = {}): ProjectHeaderProps => ({
  project,
  tabName: 'overview',
  tabSession: null,
  showSessionTab: false,
  running: 0,
  state: '',
  tabsScroll: 0,
  ...over,
});

beforeEach(() => {
  for (const group of [h.call, h.own]) for (const mock of Object.values(group)) mock.mockClear();
});

describe('ProjectHeader', () => {
  test("a project with Mercurial only has its tab in place of Git's, and the page on Git is drawn again", async () => {
    resetVcs();
    const getProjectVcs = vi.fn().mockResolvedValue({ ok: true, git: false, hg: true });
    window.api = partly<typeof window.api>({ getProjectVcs });
    try {
      const view = render(<ProjectHeader {...base()} />);
      await waitFor(() => expect(view.container.querySelector('[data-tab="hg"]')).not.toBeNull());
      expect(view.container.querySelector('[data-tab="git"]')).toBeNull();
      await waitFor(() => expect(h.own.renderOverview).toHaveBeenCalled());
    } finally {
      resetVcs();
      Reflect.deleteProperty(window, 'api');
    }
  });

  test('the Activity tab is after Factory, and gone when the project turned it off', async () => {
    const getActivitySettings = vi.fn().mockResolvedValue({ index: true, cost: true, view: false, review: true });
    window.api = partly<typeof window.api>({ getActivitySettings });
    try {
      const view = render(<ProjectHeader {...base()} />);
      await waitFor(() => expect(view.container.querySelector('[data-tab="activity"]')).toBeNull());
      expect(getActivitySettings).toHaveBeenCalledWith('p1');
      expect(view.container.querySelector('[data-tab="factory"]')).not.toBeNull();
      getActivitySettings.mockResolvedValue({ index: true, cost: true, view: true, review: true });
      view.rerender(<ProjectHeader {...base({ project: partly<ShellProject>({ ...project, id: 'p2' }) })} />);
      await waitFor(() => expect(view.container.querySelector('[data-tab="activity"]')?.textContent).toBe('Activity'));
      fireEvent.click(pick(view.container, '[data-tab="activity"]'));
      expect(h.own.showProjectTab).toHaveBeenCalledWith(expect.objectContaining({ id: 'p2' }), 'activity');
      expect(pick(view.container, '.ws-tab-window[data-window-tab="activity"]').getAttribute('title')).toBe('Open Activity in a window of its own');
    } finally {
      Reflect.deleteProperty(window, 'api');
    }
  });

  test('the name, mark, status chip, folder chips and the Note dot shown for a project with a note', () => {
    const view = render(<ProjectHeader {...base()} />);
    expect(view.container.querySelector('.ws-title')?.textContent).toBe('Alpha');
    // The name is cut short with an ellipsis when the line is narrow: the whole of it is the title.
    expect(view.container.querySelector('.ws-title')?.getAttribute('title')).toBe('Alpha');
    expect(view.container.querySelector('.mark.m28.proj-mark--lg')).not.toBeNull();
    expect(view.container.querySelector('.chip-status')?.textContent).toBe('idle');
    expect([...view.container.querySelectorAll('.stub-chip')].map((chip) => chip.textContent)).toEqual(['/demo/alpha', '/demo/beta']);
    expect(pick(view.container, '.ws-note-dot').hasAttribute('hidden')).toBe(false);
    expect(pick(view.container, '.ws-title-status').innerHTML).toBe('');
    expect(view.container.querySelector('#ws-schedules')?.textContent).toBe('Schedules');
  });

  test('a project with no folders and no note has no chips and a hidden Note dot; a state shows its dot', () => {
    const bare = partly<ShellProject>({ id: 'p2', name: 'Bare', root: '/demo/bare' });
    const view = render(<ProjectHeader {...base({ project: bare, state: 'working' })} />);
    expect(view.container.querySelectorAll('.stub-chip')).toHaveLength(0);
    expect(pick(view.container, '.ws-note-dot').hasAttribute('hidden')).toBe(true);
    expect(view.container.querySelector('.ws-title-status .dot.working.proj-dot--lg')).not.toBeNull();
  });

  test('the actions call the page: Note, Tasks, the schedules menu, New session, More, add a folder', () => {
    const view = render(<ProjectHeader {...base({ running: 3 })} />);
    const q = (selector: string): HTMLElement => pick(view.container, selector);
    fireEvent.click(q('#ws-note'));
    expect(h.call.openProjectNote).toHaveBeenCalledWith(project);
    const tasks = q('#ws-tasks');
    expect(tasks.dataset.projectId).toBe('p1');
    expect(tasks.dataset.projectPath).toBe('/demo/alpha');
    expect(tasks.dataset.projectPaths).toBe('/demo/alpha\n/demo/beta');
    expect(q('.project-task-count').textContent).toBe('3');
    expect(q('.project-task-count').style.display).toBe('');
    fireEvent.click(tasks);
    expect(h.call.showTaskPopover).toHaveBeenCalledWith({ projectPaths: ['/demo/alpha', '/demo/beta'] }, tasks);
    fireEvent.click(q('#ws-schedules'));
    expect(h.call.showProjectScheduleMenu).toHaveBeenCalledWith(project, q('#ws-schedules'));
    fireEvent.click(q('#ws-new'));
    expect(h.call.showNewSessionMenu).toHaveBeenCalledWith(project, null, q('#ws-new'));
    fireEvent.click(q('#ws-more'));
    expect(h.call.projectMenuItems).toHaveBeenCalledWith(project, { fromPage: true });
    expect(h.call.showContextMenu).toHaveBeenCalledWith([{ label: 'Rename' }], { anchor: q('#ws-more') });
    fireEvent.click(q('#ws-add-folder'));
    expect(h.call.attachFolderAsk).toHaveBeenCalledWith(project);
  });

  test('no running task hides the count', () => {
    const view = render(<ProjectHeader {...base()} />);
    const count = pick(view.container, '.project-task-count');
    expect(count.style.display).toBe('none');
    expect(count.textContent).toBe('');
  });

  test('the tabs: the open one is active, a click shows it, the window button opens it apart', () => {
    const view = render(<ProjectHeader {...base({ tabName: 'plan' })} />);
    const tabs = [...view.container.querySelectorAll<HTMLElement>('.ws-tab')].map((tab) => tab.dataset.tab);
    expect(tabs).toEqual(['overview', 'plan', 'todos', 'files', 'git', 'queue', 'factory', 'activity', 'knowledge', 'env', 'settings']);
    expect(pick(view.container, '[data-tab="git"]').textContent).toBe('Git');
    expect(view.container.querySelector('.ws-tab.active')?.getAttribute('data-tab')).toBe('plan');
    expect(view.container.querySelector('[data-tab="plan"]')?.getAttribute('title')).toBe('The phases of the plan, with the sessions that worked on them');
    fireEvent.click(pick(view.container, '[data-tab="git"]'));
    expect(h.own.showProjectTab).toHaveBeenCalledWith(project, 'git');
    const open = pick(view.container, '.ws-tab-window[data-window-tab="knowledge"]');
    expect(open.title).toBe('Open Node Knowledge in a window of its own');
    expect(open.getAttribute('aria-label')).toBe('Open Node Knowledge in a window of its own');
    fireEvent.click(open);
    expect(h.own.openProjectTabWindow).toHaveBeenCalledWith(project, 'knowledge');
  });

  test('the Sessions tab shows with a session in focus, active when it is the open one', () => {
    const session = partly<ShellSession>({ title: 'Fix login' });
    const view = render(<ProjectHeader {...base({ showSessionTab: true, tabSession: session, tabName: 'session', draw: 2 })} />);
    const tab = pick(view.container, '.ws-tab--session');
    expect(tab.className).toContain('active');
    expect(tab.title).toBe("The project's sessions, with Fix login in focus");
    expect(tab.querySelector('.dot.working.ws-tab-dot')).not.toBeNull();
    fireEvent.click(tab);
    expect(h.own.showProjectTab).toHaveBeenCalledWith(project, 'session');
  });

  test('an Overview that is not saved is asked about before another tab shows; its own tab is where it is', () => {
    const go: (() => void)[] = [];
    h.afterOverview
      .mockImplementationOnce((then) => {
        go.push(then);
      })
      .mockImplementationOnce((then) => {
        go.push(then);
      });
    const view = render(<ProjectHeader {...base({ showSessionTab: true })} />);
    fireEvent.click(pick(view.container, '[data-tab="overview"]'));
    fireEvent.click(pick(view.container, '[data-tab="session"]'));
    expect(h.afterOverview.mock.calls.map(([, to]) => to)).toEqual([{ projectId: 'p1', tab: 'overview' }, undefined]);
    expect(h.own.showProjectTab).not.toHaveBeenCalled();
    for (const then of go) then();
    expect(callsOf(h.own.showProjectTab)).toEqual([
      [project, 'overview'],
      [project, 'session'],
    ]);
  });

  test('the Sessions tab without a session in focus, not active', () => {
    const view = render(<ProjectHeader {...base({ showSessionTab: true })} />);
    const tab = pick(view.container, '.ws-tab--session');
    expect(tab.className).not.toContain('active');
    expect(tab.title).toBe("The project's open sessions");
  });
});

describe('TabGroup', () => {
  test('a tab with its window button; the button works without a handler too', () => {
    const view = render(
      <TabGroup tab="files">
        <button type="button">Files</button>
      </TabGroup>,
    );
    const button = pick(view.container, '.ws-tab-window');
    expect(button.title).toBe('Open Files in a window of its own');
    expect(() => fireEvent.click(button)).not.toThrow();
  });
});
