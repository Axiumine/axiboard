// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The header of a project window: what it is for (a tab, a comparison, a file, the note), the window's title, the tabs to move
// between in place, the state dot and the pin.
import { fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  win: null as null | { tab: string; compare?: unknown; file?: { path: string } | null },
  call: {
    markHtml: vi.fn((_project: unknown, size: number) => `<span class="mark m${size}"></span>`),
    stateDot: vi.fn((state: string, extra: string) => `<span class="dot ${state} ${extra}"></span>`),
    groupState: vi.fn(() => ''),
    projectSessionsAll: vi.fn(() => [{ id: 's1' }]),
  },
  own: { switchProjectWindowTab: vi.fn() },
}));

vi.mock('./shell-page', () => ({ call: h.call }));
vi.mock('./shell-calls', () => ({ own: h.own }));
vi.mock('./project-window', () => ({
  PROJECT_WINDOW_TAB_LABELS: { overview: 'Overview', plan: 'Plan', todos: 'Todos', files: 'Files', git: 'Git', factory: 'Factory', activity: 'Activity', knowledge: 'Node Knowledge', env: 'Preload', queue: 'Queue', settings: 'Settings' },
  PROJECT_WINDOW_TAB_ORDER: ['overview', 'plan', 'todos', 'files', 'git', 'factory', 'activity', 'knowledge', 'env', 'queue', 'settings'],
  projectWindow: () => h.win,
}));

import { ProjectWindowHeader, windowHeaderModel } from './ProjectWindowHeader';
import type { ShellProject } from './shell-state';
import { must, pick } from '../../../../testing/dom-query';
import { installApi } from '../activity/activity.scenarios';
import { partly } from '../../../../testing/stand-in';

const project = partly<ShellProject>({ id: 'p1', name: 'Alpha' });

beforeEach(() => {
  h.win = { tab: 'plan' };
  h.call.groupState.mockReset().mockReturnValue('');
  h.own.switchProjectWindowTab.mockReset();
});

describe('windowHeaderModel', () => {
  test('a tab window is labelled by its tab, shows the other tabs and sets the window title', () => {
    expect(windowHeaderModel(project, 'plan')).toEqual({ project, tabName: 'plan', label: 'Plan', tabs: true, state: '' });
    expect(document.title).toBe('Alpha · Plan');
    expect(h.call.projectSessionsAll).toHaveBeenCalledWith(project);
  });

  test('an unknown tab is labelled Overview', () => {
    expect(windowHeaderModel(project, 'zzz').label).toBe('Overview');
  });

  test('a comparison shows no tabs', () => {
    h.win = { tab: 'git', compare: { repo: '/r', hashes: [] } };
    const model = windowHeaderModel(project, 'git');
    expect(model).toMatchObject({ label: 'Compare', tabs: false });
    expect(document.title).toBe('Alpha · Compare');
  });

  test('a file is labelled by its name, or by its whole path when the name comes out empty', () => {
    h.win = { tab: 'git', file: { path: '/demo/alpha/src/main.ts' } };
    expect(windowHeaderModel(project, 'git')).toMatchObject({ label: 'main.ts', tabs: false });
    h.win = { tab: 'git', file: { path: '' } };
    expect(windowHeaderModel(project, 'git')).toMatchObject({ label: '', tabs: false });
  });

  test('the note window is labelled Note and shows no tabs; the state of the sessions comes along', () => {
    h.win = { tab: 'note' };
    h.call.groupState.mockReturnValue('working');
    expect(windowHeaderModel(project, 'note')).toMatchObject({ label: 'Note', tabs: false, state: 'working' });
  });
});

describe('ProjectWindowHeader', () => {
  test('a tab window: the title, every tab with the open one current, a click switches', () => {
    const model = windowHeaderModel(project, 'plan');
    const view = render(<ProjectWindowHeader model={model} draw={3} />);
    expect(view.container.querySelector('.ws-title')?.textContent).toBe('Alpha');
    // The name is cut short with an ellipsis when the line is narrow: the whole of it is the title.
    expect(view.container.querySelector('.ws-title')?.getAttribute('title')).toBe('Alpha');
    expect(view.container.querySelector('.mark.m26')).not.toBeNull();
    expect(view.container.querySelector('.ws-window-tab')).toBeNull();
    expect(pick(view.container, '.ws-title-status').innerHTML).toBe('');
    expect(view.container.querySelector('nav')?.getAttribute('aria-label')).toBe('Tabs of Alpha');
    const buttons = [...view.container.querySelectorAll<HTMLElement>('.ws-window-tab-btn')];
    expect(buttons.map((button) => button.dataset.windowTab)).toEqual(['overview', 'plan', 'todos', 'files', 'git', 'factory', 'activity', 'knowledge', 'env', 'queue', 'settings']);
    expect(view.container.querySelector('.ws-window-tab-btn.active')?.getAttribute('aria-current')).toBe('page');
    expect(must(buttons.at(0)).hasAttribute('aria-current')).toBe(false);
    fireEvent.click(must(buttons.at(2)));
    expect(h.own.switchProjectWindowTab).toHaveBeenCalledWith(project, 'todos');
    expect(view.container.querySelector('#tool-window-pin')?.getAttribute('aria-pressed')).toBe('false');
  });

  test('the Activity tab is not there in a project that turned it off, or its index', async () => {
    const settings = { index: true, cost: true, view: true, review: true };
    const getActivitySettings = vi.fn().mockResolvedValue(settings);
    const restore = installApi({ getActivitySettings });
    const tabs = (view: ReturnType<typeof render>) => [...view.container.querySelectorAll<HTMLElement>('.ws-window-tab-btn')].map((button) => button.dataset.windowTab);
    const shown = render(<ProjectWindowHeader model={windowHeaderModel(project, 'plan')} />);
    await waitFor(() => expect(getActivitySettings).toHaveBeenCalledWith('p1'));
    expect(tabs(shown)).toContain('activity');
    for (const off of ['view', 'index']) {
      getActivitySettings.mockResolvedValue({ ...settings, [off]: false });
      const view = render(<ProjectWindowHeader model={windowHeaderModel(project, 'plan')} />);
      await waitFor(() => expect(tabs(view)).not.toContain('activity'));
      expect(tabs(view)).toHaveLength(10);
    }
    restore();
  });

  test('a window for one thing: its label in place of the tabs, the state dot shown', () => {
    h.win = { tab: 'note' };
    h.call.groupState.mockReturnValue('idle');
    const view = render(<ProjectWindowHeader model={windowHeaderModel(project, 'note')} />);
    expect(view.container.querySelector('.ws-window-tab')?.textContent).toBe('Note');
    expect(view.container.querySelector('nav')).toBeNull();
    expect(view.container.querySelector('.ws-title-status .dot.idle.proj-dot--lg')).not.toBeNull();
  });
});
