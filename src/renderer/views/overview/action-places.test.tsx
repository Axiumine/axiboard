// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the actions of the widgets happen: only where the user still is when the answer comes, in the window that has the
// tab, and the sessions in the main one. And a question before the ones that need it.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { alerts, api, asked, at, confirms, later, LEFT, openPage, OTHER, page, press, PROJECT, readAgain, seen, settled, SOURCES } from '../../../../testing/overview-actions-world';
import type { Action } from '../../../../shared/src/overview/types';
import { runForOverview, runSessionsAction } from './actions';
import { dropEdit, isComposed, openEdit, whenEditAsked } from './edit/open-edits';
import { setEditInPage } from './edit/leave';
import type { Edit } from '../../../../shared/src/overview/edit';
import type { EditState, EditStore } from '../../../../shared/src/overview/edit-store';
import { callArg, callsOf } from '../../../../testing/must';
import { need } from '../../../../testing/need-value';
import { partly, unchecked } from '../../../../testing/stand-in';

const REPO = '/work/shop';
const said = (): unknown[] => alerts.mock.calls.map(([text]) => text);
const FILE = { path: 'src/cart.ts', oldPath: null, code: ' M', kind: 'modified' as const, side: 'staged' as const };

beforeEach(() => {
  openPage();
});
afterEach(() => {
  dropEdit('p1');
  dropEdit('p2');
});

/** Every action that waits for an answer before it opens something: what it asks, and an answer that would open it. */
const WAITING: [string, Action, string, unknown][] = [
  ['a phase', { op: 'open-tab', tab: 'plan', view: 'f1' }, 'getProjectPlan', { ok: true, plan: { phases: [{ id: 'f1' }] } }],
  ['the activity', { op: 'open-tab', tab: 'activity' }, 'getActivitySettings', { index: true, view: true }],
  ['a signal', { op: 'open-signal', kind: 'failing-tool', subject: 'Bash' }, 'getActivitySettings', { index: true, view: true }],
  ['a job', { op: 'open-job', jobId: 'j1' }, 'getFactoryState', { jobs: [{ id: 'j1' }] }],
  ['a changed file', { op: 'open-changes', vcs: 'git', repoPath: REPO, file: FILE }, 'getProjectGitDiff', {}],
  ['a commit', { op: 'commit' }, 'getProjectGitInfo', { repositories: [{ path: REPO, changes: [{ staged: true }] }] }],
  ['a pull request', { op: 'new-pull-request' }, 'getProjectForges', { repositories: [{ path: REPO, github: true }] }],
  ['a schedule', { op: 'open-schedule', id: 'c1' }, 'loadSchedules', [{ id: 'c1' }]],
  ['the menu of an item', { op: 'start-plan-item', file: 'todos', id: 't1' }, 'loadProjectPlan', { data: { todos: [{ id: 't1', text: 'Call' }] } }],
  ['a symbol', { op: 'open-symbol', folder: REPO, name: 'total' }, 'knowledgeQuery', { ok: true }],
  ['a file to write', { op: 'write-file', name: 'memory.md' }, 'listProjectDirectory', { ok: true, entries: [] }],
];

describe('an answer that comes', () => {
  test.each(WAITING)('for %s opens it where the user waited for it', async (_, action, asks, answer) => {
    openPage();
    const { answer: give } = later(asks);
    const done = press(action);
    await settled();
    expect(seen()).toEqual([]);
    give(answer);
    expect(await done).toBe(true);
    expect(seen()).not.toEqual([]);
    expect(seen()).not.toContain('alert');
  });

  test.each(WAITING)('for %s when the user is elsewhere ends in silence, whatever it says', async (_, action, asks, answer) => {
    for (const leave of Object.values(LEFT)) {
      for (const settle of ['answer', 'fail'] as const) {
        openPage();
        const wait = later(asks);
        const done = press(action);
        await settled();
        leave();
        if (settle === 'answer') wait.answer(answer);
        else wait.fail(new Error('It failed.'));
        expect(await done).toBe(false);
        expect(seen()).toEqual([]);
        expect(readAgain()).toEqual([]);
      }
    }
  });

  test('that failed is said to who waited for it', async () => {
    for (const [, action, asks] of WAITING) {
      openPage();
      const wait = later(asks);
      const done = press(action);
      wait.fail(new Error('It failed.'));
      expect(await done).toBe(false);
      expect(said()).toEqual(['It failed.']);
    }
  });

  test('with the merged worktrees looks again at the Git tab, and at its view', async () => {
    const action: Action = { op: 'open-merged', repoPath: REPO, mainPath: '/work/main' };
    for (const leave of [
      () => {
        at.tab = 'plan';
      },
      () => {
        page.projectGitView.mockReturnValue('pulls');
      },
    ]) {
      openPage();
      at.worktrees = [{ mainPath: '/work/main' }];
      const { answer } = later('reload');
      const done = press(action);
      await settled();
      expect(page.showProjectTab).toHaveBeenCalledOnce();
      leave();
      answer(undefined);
      expect(await done).toBe(false);
      expect(page.merged).not.toHaveBeenCalled();
      expect(said()).toEqual([]);
    }
  });

  test('to a page that is not there, as before a project is open, opens nothing', async () => {
    at.selected = null;
    openPage({ getFactoryState: { jobs: [{ id: 'j1' }] } });
    document.getElementById('project-viewer')?.remove();
    expect(await press({ op: 'open-job', jobId: 'j1' })).toBe(true);
  });

  test('to a menu, once the user is elsewhere, opens nothing', async () => {
    openPage({
      getProjectGitInfo: {
        repositories: [
          { path: REPO, changes: [{}] },
          { path: '/work/shop-api', changes: [{}] },
        ],
      },
    });
    at.window = { projectId: 'p1', tab: 'overview' };
    await press({ op: 'commit' });
    const lines = unchecked<{ onClick: () => void }[]>(callArg(page.showContextMenu, 0, 0));
    const { answer } = later('askTabWindow');
    need(lines[0], 'line').onClick();
    at.window = { projectId: 'p1', tab: 'plan' };
    answer(false);
    await settled();
    expect(page.switchProjectWindowTab).not.toHaveBeenCalled();
    expect(said()).toEqual([]);
  });
});

describe('an Overview in a window of its own', () => {
  beforeEach(() => {
    at.window = { projectId: 'p1', tab: 'overview' };
    // The main window's page is not this one's.
    document.getElementById('project-viewer')?.remove();
  });

  test('gives the whole action to the window that has the tab, and does nothing here', async () => {
    openPage({ askTabWindow: true });
    at.window = { projectId: 'p1', tab: 'overview' };
    const action: Action = { op: 'open-issue', repoPath: REPO, number: 7 };
    expect(await press(action)).toBe(true);
    expect(api['askTabWindow']).toHaveBeenCalledExactlyOnceWith('git', action, SOURCES);
    expect(page.setProjectGitView).not.toHaveBeenCalled();
    expect(seen()).toEqual([]);
    // Nor what comes after the tab.
    openPage({ askTabWindow: true, knowledgeQuery: { ok: true }, listProjectDirectory: null });
    at.window = { projectId: 'p1', tab: 'overview' };
    await press({ op: 'open-symbol', folder: REPO, name: 'total' });
    await press({ op: 'write-file', name: 'memory.md' });
    await press({ op: 'open-merged', repoPath: REPO, mainPath: '/work/main' });
    await press({ op: 'turn-on', what: 'activity' });
    expect(seen()).toEqual([]);
    expect(page.reload).not.toHaveBeenCalled();
  });

  test('gives the repository that was picked, so that the other window does not ask again', async () => {
    openPage({ askTabWindow: true, getProjectForges: { repositories: [{ path: REPO, gitlab: true }] }, getProjectGitInfo: { repositories: [{ path: REPO, changes: [{}] }] } });
    at.window = { projectId: 'p1', tab: 'overview' };
    await press({ op: 'new-pull-request' });
    expect(api['askTabWindow']).toHaveBeenLastCalledWith('git', { op: 'new-pull-request', repoPath: REPO, service: 'gitlab' }, SOURCES);
    await press({ op: 'commit' });
    expect(api['askTabWindow']).toHaveBeenLastCalledWith('git', { op: 'open-changes', vcs: 'git', repoPath: REPO }, SOURCES);
  });

  test('moves to the tab that has no window, once it knows what to show', async () => {
    page.switchProjectWindowTab.mockImplementation(() => {
      expect(page.setProjectGitView).toHaveBeenCalledOnce();
      return Promise.resolve();
    });
    expect(await press({ op: 'open-issue', repoPath: REPO, number: 7 })).toBe(true);
    expect(page.switchProjectWindowTab).toHaveBeenCalledExactlyOnceWith(PROJECT, 'git');
    expect(page.showProjectTab).not.toHaveBeenCalled();
    at.window = { projectId: 'p1', tab: 'git' };
    await press({ op: 'open-issue', repoPath: REPO, number: 7 });
    expect(page.showProjectTab).toHaveBeenCalledExactlyOnceWith(PROJECT, 'git');
  });

  test('that moved to another tab meanwhile stays there', async () => {
    const { answer } = later('askTabWindow');
    const done = press({ op: 'open-tab', tab: 'todos' });
    at.window = { projectId: 'p1', tab: 'plan' };
    answer(false);
    expect(await done).toBe(false);
    expect(seen()).toEqual([]);
  });

  test('has the sessions shown in the main window, which it says when it is closed', async () => {
    const action: Action = { op: 'open-sessions', step: 'attention' };
    expect(await press(action)).toBe(true);
    expect(api['runInMainWindow']).toHaveBeenLastCalledWith('runSessionsAction', ['p1', action, SOURCES]);
    await press({ op: 'open-tab', tab: 'session' });
    expect(api['runInMainWindow']).toHaveBeenLastCalledWith('runSessionsAction', ['p1', { op: 'open-tab', tab: 'session' }, SOURCES]);
    expect(page.showProjectCards).not.toHaveBeenCalled();
    asked('runInMainWindow').mockResolvedValue(false);
    expect(await press(action)).toBe(false);
    expect(said()).toEqual(['The main window is not open.']);
  });

  test('opens the pages of all the projects in the windows they have', async () => {
    openPage({ openToolWindow: true });
    at.window = { projectId: 'p1', tab: 'overview' };
    await press({ op: 'open-page', page: 'stats' });
    await press({ op: 'open-page', page: 'task-manager' });
    expect(callsOf(asked('openToolWindow'))).toEqual([['stats'], ['task-manager']]);
    expect(page.showStatsPage).not.toHaveBeenCalled();
  });
});

describe('an action another window asked for', () => {
  const ACTION: Action = { op: 'open-tab', tab: 'todos' };

  test('is done on the project of this window', async () => {
    at.window = { projectId: 'p2', tab: 'todos' };
    await runForOverview(ACTION, SOURCES);
    expect(page.showProjectTab).toHaveBeenCalledExactlyOnceWith(OTHER, 'todos');
    at.window = { projectId: 'gone', tab: 'todos' };
    await runForOverview(ACTION, SOURCES);
    expect(said()).toEqual(['This project is not in Axiboard any more.']);
  });

  test('is not the Overview’s when it is a session or a file to show, which the session map asked for', async () => {
    at.window = { projectId: 'gone', tab: 'sessions' };
    await runForOverview({ op: 'show-here', session: 's1' }, SOURCES);
    expect(seen()).toEqual([]);
  });

  test('starts to compose its Overview', async () => {
    const start = vi.fn();
    at.window = { projectId: 'p2', tab: 'overview' };
    await runForOverview({ op: 'edit-overview' }, []);
    whenEditAsked('p2', start)();
    expect(start).toHaveBeenCalledOnce();
    at.window = { projectId: 'gone', tab: 'overview' };
    await runForOverview({ op: 'edit-overview' }, []);
    expect(said()).toEqual([]);
  });

  test('about the sessions selects their project, if it is another one', async () => {
    const action: Action = { op: 'open-sessions' };
    await runSessionsAction('p1', action, SOURCES);
    expect(page.selectProject).not.toHaveBeenCalled();
    await runSessionsAction('p2', action, SOURCES);
    expect(page.selectProject).toHaveBeenCalledExactlyOnceWith('p2', { tab: 'overview' });
    expect(callsOf(page.showProjectCards)).toEqual([[PROJECT], [OTHER]]);
    at.selected = null;
    await runSessionsAction('p1', action, SOURCES);
    expect(page.selectProject).toHaveBeenLastCalledWith('p1', { tab: 'overview' });
    await runSessionsAction('gone', action, SOURCES);
    expect(said()).toEqual(['This project is not in Axiboard any more.']);
  });

  test('about the sessions asks first about an Overview that is composed here', async () => {
    openPage({ confirmUnsavedChanges: 'cancel' });
    const empty = { layout: { version: 1 as const, items: [] }, revision: 0 };
    openEdit(PROJECT, { ...empty, own: false, common: empty });
    const editor = document.createElement('div');
    editor.getClientRects = () => partly<DOMRectList>({ length: 1 });
    let isUnsaved = false;
    const store = partly<EditStore>({
      get isUnsaved() {
        return isUnsaved;
      },
      state: () => partly<EditState>({ edit: partly<Edit>({ scope: 'all' }), isSaving: false }),
    });
    const taken = setEditInPage({ project: PROJECT, store }, editor);
    isUnsaved = true;
    await runSessionsAction('p2', { op: 'open-sessions' }, SOURCES);
    expect(api['confirmUnsavedChanges']).toHaveBeenCalledOnce();
    expect(page.selectProject).not.toHaveBeenCalled();
    expect(isComposed('p1')).toBe(true);
    taken();
  });
});

describe('a question', () => {
  test('is asked before the action, and a no does nothing', async () => {
    confirms.mockReturnValue(false);
    expect(await press({ op: 'open-tab', tab: 'todos' }, { confirm: 'Really?' })).toBe(false);
    expect(confirms).toHaveBeenCalledExactlyOnceWith('Really?');
    expect(seen()).toEqual([]);
    confirms.mockReturnValue(true);
    expect(await press({ op: 'open-tab', tab: 'todos' }, { confirm: 'Really?' })).toBe(true);
    expect(page.showProjectTab).toHaveBeenCalledOnce();
  });
});
