// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, test } from '@jest/globals';

import { gitViewOn, gitViews, PROJECT_TABS, hasSessionsTab, parseGitView, parseSessionView, parseTab, planTabMeta, sessionsModeFor, shownTab, swipeTab } from '../tabs';

describe('parseTab', () => {
  it('returns a known key as it is', () => {
    expect(parseTab('git')).toBe('git');
    expect(parseTab('plan')).toBe('plan');
    expect(parseTab('todos')).toBe('todos');
    expect(parseTab('session')).toBe('session');
    expect(parseTab('factory')).toBe('factory');
    expect(parseTab('activity')).toBe('activity');
  });

  it('opens Git for the tabs that moved under it', () => {
    expect(parseTab('gitgraph')).toBe('git');
    expect(parseTab('worktrees')).toBe('git');
  });

  it('falls back to overview for anything else', () => {
    expect(parseTab('x')).toBe('overview');
    expect(parseTab('changes')).toBe('overview');
    expect(parseTab(undefined)).toBe('overview');
    expect(parseTab(['plan'])).toBe('overview');
    expect(parseTab(null)).toBe('overview');
  });
});

describe('parseGitView', () => {
  it('reads a view, or the old tab it replaces', () => {
    expect(parseGitView('worktrees')).toBe('worktrees');
    expect(parseGitView('history')).toBe('history');
    expect(parseGitView('pulls')).toBe('pulls');
    expect(parseGitView('issues')).toBe('issues');
    expect(parseGitView('gitlab-pipelines')).toBe('gitlab-pipelines');
    expect(parseGitView('gitgraph')).toBe('history');
    // The Changes view is the History's Uncommitted Changes row now.
    expect(parseGitView('changes')).toBe('history');
    expect(parseGitView('git')).toBeNull();
    expect(parseGitView(undefined)).toBeNull();
  });

  it('opens the view of GitLab that was open while GitLab was one view', () => {
    expect(parseGitView('gitlab', 'pipelines')).toBe('gitlab-pipelines');
    expect(parseGitView('gitlab')).toBe('gitlab-mrs');
    expect(parseGitView('history', 'pipelines')).toBe('history');
  });
});

describe('PROJECT_TABS', () => {
  it('lists the tabs in the desktop order', () => {
    expect(PROJECT_TABS.map((t) => t.label)).toEqual(['Overview', 'Sessions', 'Plan', 'Todos', 'Files', 'Git', 'Mercurial', 'Factory', 'Activity', 'Node Knowledge', 'Preload', 'Queue', 'Settings']);
  });
});

describe('the views of the Git tab', () => {
  const GITHUB = { github: true, gitlab: false };
  const GITLAB = { github: false, gitlab: true };
  const labels = (...args: Parameters<typeof gitViews>) => gitViews(...args).map((view) => view.label);

  it('are the desktop\'s, by the service the repository is on', () => {
    expect(labels(GITHUB, 'history', true)).toEqual(['History', 'Worktrees', 'GH Pull Requests', 'GH Issues', 'GH Actions']);
    expect(labels(GITLAB, 'history', true)).toEqual(['History', 'Worktrees', 'GLab Merge Requests', 'GLab Issues', 'GLab Pipelines']);
    expect(labels({ github: false, gitlab: false }, 'history', true)).toEqual(['History', 'Worktrees']);
    expect(labels(null, 'pulls', true)).toEqual(['History', 'Worktrees', 'GH Pull Requests', 'GH Issues', 'GH Actions']);
  });

  it('leave out GH Issues on a computer that cannot give them to a phone', () => {
    expect(labels(GITHUB, 'issues', false)).toEqual(['History', 'Worktrees', 'GH Pull Requests', 'GH Actions']);
    expect(gitViewOn('issues', GITHUB, false)).toBe('history');
    expect(gitViewOn('gitlab-issues', GITHUB, false)).toBe('history');
    expect(gitViewOn('issues', GITLAB, false)).toBe('gitlab-issues');
  });

  it('go to the same place on the other service', () => {
    expect(gitViewOn('issues', GITLAB, true)).toBe('gitlab-issues');
    expect(gitViewOn('gitlab-mrs', GITHUB, true)).toBe('pulls');
    expect(gitViewOn('worktrees', GITLAB, true)).toBe('worktrees');
    expect(gitViewOn('actions', null, true)).toBe('actions');
  });
});

describe('planTabMeta', () => {
  const data = (done: number, total: number, todos: boolean[]) => ({ plan: { done, total }, todos: todos.map((d) => ({ done: d })) });

  it('notes the phases done on Plan and the open todos on Todos', () => {
    expect(planTabMeta(data(3, 7, [false, true, false]))).toEqual({ plan: '3/7', todos: '2' });
  });

  it('leaves out a tab with nothing to count', () => {
    expect(planTabMeta(data(0, 0, [false]))).toEqual({ todos: '1' });
    expect(planTabMeta(data(1, 2, [true]))).toEqual({ plan: '1/2' });
    expect(planTabMeta(data(0, 0, []))).toBeUndefined();
  });

  it('is nothing while the plan is loading or could not be read', () => {
    expect(planTabMeta(undefined)).toBeUndefined();
    expect(planTabMeta({ ...data(1, 2, [false]), error: 'gone' })).toBeUndefined();
  });
});

describe('parseSessionView', () => {
  it('reads chat or terminal, nothing else', () => {
    expect(parseSessionView('terminal')).toBe('terminal');
    expect(parseSessionView('chat')).toBe('chat');
    expect(parseSessionView('x')).toBeUndefined();
    expect(parseSessionView(undefined)).toBeUndefined();
  });
});

describe('swipeTab', () => {
  // The bar without Session: no session opened in the project yet.
  const tabs = PROJECT_TABS.filter(({ key }) => key !== 'session');
  const swipe = (dx: number, { dy = 0, vx = 0 } = {}) => ({ dx, dy, vx });

  it('goes to the next tab for a swipe to the left and to the one before for a swipe to the right', () => {
    expect(swipeTab(tabs, 'plan', swipe(-80))).toBe('todos');
    expect(swipeTab(tabs, 'todos', swipe(-80))).toBe('files');
    expect(swipeTab(tabs, 'plan', swipe(80))).toBe('overview');
    // Session is skipped when it is not in the bar, and taken when it is.
    expect(swipeTab(tabs, 'overview', swipe(-80))).toBe('plan');
    expect(swipeTab(PROJECT_TABS, 'overview', swipe(-80))).toBe('session');
  });

  it('stops at the first and the last tab', () => {
    expect(swipeTab(tabs, 'overview', swipe(80))).toBeNull();
    expect(swipeTab(tabs, 'settings', swipe(-80))).toBeNull();
  });

  it('takes a short swipe only when it is fast', () => {
    expect(swipeTab(tabs, 'plan', swipe(-40))).toBeNull();
    expect(swipeTab(tabs, 'plan', swipe(-40, { vx: -900 }))).toBe('todos');
    expect(swipeTab(tabs, 'plan', swipe(-20, { vx: -2000 }))).toBeNull();
  });

  it('leaves a move that went more up or down than sideways', () => {
    expect(swipeTab(tabs, 'plan', swipe(-80, { dy: 70 }))).toBeNull();
    expect(swipeTab(tabs, 'plan', swipe(-80, { dy: 40 }))).toBe('todos');
  });

  it('does nothing for a tab that is not in the bar', () => {
    expect(swipeTab(tabs, 'session', swipe(-80))).toBeNull();
  });
});

test('the Sessions tab is there while a session runs, one was opened or its cards were', () => {
  expect(hasSessionsTab({ sessionId: null, running: false, mode: undefined })).toBe(false);
  expect(hasSessionsTab({ sessionId: null, running: true, mode: undefined })).toBe(true);
  expect(hasSessionsTab({ sessionId: 's', running: false, mode: 'session' })).toBe(true);
  expect(hasSessionsTab({ sessionId: null, running: false, mode: 'cards' })).toBe(true);
});

test('it shows the opened session unless the cards were asked for, and the cards without one', () => {
  expect(sessionsModeFor('s', undefined)).toBe('session');
  expect(sessionsModeFor('s', 'session')).toBe('session');
  expect(sessionsModeFor('s', 'cards')).toBe('cards');
  expect(sessionsModeFor(null, 'session')).toBe('cards');
});

describe('shownTab', () => {
  const tabs = PROJECT_TABS.filter(({ key }) => key !== 'factory');

  it('is the tab asked for when the bar has it', () => {
    expect(shownTab(tabs, 'git')).toBe('git');
  });

  it('is Overview when the bar no longer has it, so the page is never blank', () => {
    expect(shownTab(tabs, 'factory')).toBe('overview');
  });

  it('is Overview for the Activity tab of a project that turned it off, and the tab again when it is back', () => {
    const without = PROJECT_TABS.filter(({ key }) => key !== 'activity');
    expect(shownTab(without, 'activity')).toBe('overview');
    expect(shownTab(PROJECT_TABS, 'activity')).toBe('activity');
  });
});
