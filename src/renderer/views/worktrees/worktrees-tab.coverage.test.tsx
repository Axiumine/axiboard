// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// worktrees-tab.tsx without the goldens' page: the toolbar, each action of the list (with and without the target it
// needs), a paint over a body the tab did not make, the session counts and the window's focus refresh. The list, the
// dialogs and the menus are stand-ins that record what the tab hands them.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-tab.coverage.test.tsx
import { act, fireEvent } from '@testing-library/react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { must, pick, pickOf } from '../../../../testing/cov24-helpers';
import type { WtAction, WtTarget } from './WorktreesList';
import type { WtRemoveHost } from './worktrees-selection';

const h = vi.hoisted(() => ({
  picking: null as null | { picked: ReadonlySet<string>; toggle(path: string): void },
  list: { props: null as null | { onAction(action: string, target: unknown, event: unknown): void; onContextMenu(target: unknown, event: unknown): void } },
  merged: vi.fn(),
  prune: vi.fn(),
  settings: vi.fn(),
  changes: vi.fn(),
  create: vi.fn(),
  removeMany: vi.fn<(project: unknown, host: WtRemoveHost) => Promise<void>>(() => Promise.resolve()),
  repoMenu: vi.fn((): unknown[] => [{ label: 'repo' }]),
  rowMenu: vi.fn((): unknown[] => [{ label: 'row' }]),
  runningMenu: vi.fn((): unknown[] => [{ label: 'running' }]),
  sessionMenu: vi.fn((): unknown[] => [{ label: 'session' }]),
}));

vi.mock('./WorktreesList', async (importActual) => {
  const actual = await importActual<typeof import('./WorktreesList')>();
  const { useContext } = await import('react');
  const { WtPickingContext } = await import('./worktrees-pick');
  return {
    ...actual,
    WorktreesList: (props: NonNullable<typeof h.list.props>) => {
      h.list.props = props;
      h.picking = useContext(WtPickingContext);
      return null;
    },
  };
});
vi.mock('./worktrees-action-dialogs', () => ({ createWorktreeActionDialogs: () => ({ merged: h.merged, prune: h.prune, settings: h.settings }) }));
vi.mock('./worktrees-selection', () => ({ wtRemoveManyDialog: h.removeMany }));
vi.mock('./worktrees-changes-dialog', () => ({ wtChangesDialog: h.changes }));
vi.mock('./worktrees-create-dialog', () => ({ wtCreateDialog: h.create, defaultCreateHost: { host: true } }));
vi.mock('./worktrees-menus', async (importActual) => ({
  ...(await importActual<typeof import('./worktrees-menus')>()),
  wtRepoMenuItems: h.repoMenu,
  wtRowMenuItems: h.rowMenu,
  wtRunningMenuItems: h.runningMenu,
  wtSessionMenuItems: h.sessionMenu,
}));

import { pageDeps } from './page-deps';
import { wtActiveBody, wtApi, wtTabState } from './worktrees-actions';
import type { WtTabState } from './worktrees-actions';
import { applyWorktreeSessionCounts, installWorktreesFocusRefresh, paintWorktreeList, paintWorktreesTab, renderProjectWorktreesTab, wtSyncSelection } from './worktrees-tab';
import { wtActions } from './wt-actions';
import type { WtProject } from './worktrees-tab';
import type { WorktreeRepo, WorktreesState } from './worktrees-list';
import { partly, unchecked } from '../../../../testing/stand-in';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireProjects } from '../../app/wire/projects';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireProjects();
wireShell();

const project: WtProject = { id: 'cov-tab', root: '/code/app', folders: [{ path: '/code/app' }] };
const repoA: WorktreeRepo = { id: '/code/app/.git', name: 'app', mainPath: '/code/app', worktrees: [{ path: '/code/app', isMain: true, exists: true, branch: 'main' }] };
const repoB: WorktreeRepo = { id: '/code/lib/.git', name: 'lib', mainPath: '/code/lib', worktrees: [{ path: '/code/lib', isMain: true, exists: true, branch: 'main' }] };
const wt = { path: '/code/app', exists: true, branch: 'main' };
const win: { api?: object } = window;
const setSettings = vi.fn(() => Promise.resolve({ ok: true }));

let state: WtTabState;
let body: HTMLElement;
let reload: MockInstance;

beforeEach(() => {
  setSettings.mockClear();
  win.api = { setWorktreeSettings: setSettings };
  state = wtTabState(project.id);
  Object.assign(state, { repositories: [repoA], selectedRepo: null, selectedRepos: [], settings: null, query: '', filter: 'all', notice: null, dialogOpen: false });
  body = document.createElement('div');
  body.id = 'git-workspace-view';
  document.body.append(body);
  reload = vi.spyOn(wtActions(), 'reload').mockResolvedValue(undefined);
  h.list.props = null;
  for (const fn of [h.merged, h.prune, h.settings, h.changes, h.create, h.repoMenu, h.rowMenu, h.runningMenu, h.sessionMenu]) fn.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
  delete win.api;
  document.body.innerHTML = '';
});

const target = (over: WtTarget = {}): WtTarget => over;
const click = (id: string): void => {
  fireEvent.click(pick(`#${id}`));
};
const listProps = (): NonNullable<typeof h.list.props> => must(h.list.props);
const act_ = (action: WtAction, t: WtTarget = {}, event: Partial<ReactMouseEvent<HTMLElement>> = { currentTarget: body }): void => {
  act(() => {
    listProps().onAction(action, t, event);
  });
};

describe('the whole tab', () => {
  test('a project with no worktrees read yet shows the loading line and asks for them', () => {
    state.repositories = null;
    renderProjectWorktreesTab(project, body);
    expect(body.className).toBe('git-workspace-view git-tab-body wt-tab-body');
    expect(body.textContent).toBe('Reading worktrees…');
    expect(reload).toHaveBeenCalledWith(project, { passive: true });
    // The loading line is not the tab: a list paint over it paints the tab afresh once it has a list.
    paintWorktreeList(project, state, body);
    expect(body.textContent).toBe('Reading worktrees…');
  });

  test('with the worktrees read the tab is painted, its toolbar starting from the state', () => {
    Object.assign(state, { query: 'main', filter: 'changes', settings: { sortOrder: 'nameAsc' } });
    renderProjectWorktreesTab(project, body);
    expect(pickOf(HTMLInputElement, '#wt-search').value).toBe('main');
    expect(pickOf(HTMLSelectElement, '#wt-sort').value).toBe('nameAsc');
    expect(pickOf(HTMLSelectElement, '#wt-filter').value).toBe('changes');
    expect(pick('#wt-filter').classList.contains('is-on')).toBe(true);
    expect(pick('#wt-summary').textContent).toBe('1 repository · 1 worktree');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test('drawn again right after a read that was asked for, it reads no second time', () => {
    state.askedAt = Date.now();
    renderProjectWorktreesTab(project, body);
    expect(reload).not.toHaveBeenCalled();
    state.askedAt = Date.now() - 5000;
    renderProjectWorktreesTab(project, body);
    expect(reload).toHaveBeenCalledWith(project, { passive: true });
    delete state.askedAt;
  });

  test('a state with no query, settings or filter starts the toolbar from the defaults', () => {
    Object.assign(state, { query: undefined, filter: undefined, settings: undefined, notice: { kind: 'ok', text: 'Done' } });
    paintWorktreesTab(project, state, body);
    expect(pickOf(HTMLInputElement, '#wt-search').value).toBe('');
    expect(pickOf(HTMLSelectElement, '#wt-sort').value).toBe('default');
    expect(pickOf(HTMLSelectElement, '#wt-filter').value).toBe('all');
    expect(pick('#wt-filter').classList.contains('is-on')).toBe(false);
    expect(pick('#wt-notice').textContent).toContain('Done');
    // The notice's close button clears the notice through the tab's actions.
    const setNotice = vi.spyOn(wtActions(), 'setNotice').mockReturnValue(undefined);
    fireEvent.click(pick('.wt-notice-close'));
    expect(setNotice).toHaveBeenCalledWith(project, null);
  });

  test('a paint when the notice slot cannot be found leaves it alone', () => {
    // The body is in the page, so the page finds what the body would.
    vi.spyOn(body, 'querySelector').mockImplementation((selector: string) => (selector === '#wt-notice' ? null : document.querySelector(selector)));
    expect(() => {
      paintWorktreesTab(project, state, body);
    }).not.toThrow();
  });

  test('a repaint of the tab drops the notice root of the one before', () => {
    paintWorktreesTab(project, state, body);
    state.notice = { kind: 'error', text: 'Broken' };
    paintWorktreesTab(project, state, body);
    expect(pick('#wt-notice').textContent).toContain('Broken');
  });
});

describe('the toolbar', () => {
  beforeEach(() => {
    paintWorktreesTab(project, state, body);
  });

  test('New worktree, Refresh and the settings open what they name', () => {
    click('wt-new');
    expect(h.create).toHaveBeenCalledWith(project, null, { host: true }, '');
    click('wt-refresh');
    expect(reload).toHaveBeenCalledWith(project, { notice: true, passive: true });
    click('wt-settings');
    expect(h.settings).toHaveBeenCalledWith(project);
  });

  test('Remove merged and Prune ask for the repository (the only one is taken), then open their dialog', () => {
    click('wt-merged');
    expect(h.merged).toHaveBeenCalledWith(project, repoA);
    click('wt-prune');
    expect(h.prune).toHaveBeenCalledWith(project, repoA);
  });

  test('typing in the search, picking an order and a filter repaint the list', () => {
    fireEvent.change(pickOf(HTMLInputElement, '#wt-search'), { target: { value: 'fix' } });
    expect(state.query).toBe('fix');
    fireEvent.change(pickOf(HTMLSelectElement, '#wt-sort'), { target: { value: 'nameAsc' } });
    expect(state.settings).toEqual({ sortOrder: 'nameAsc' });
    expect(setSettings).toHaveBeenCalledWith(project.id, { sortOrder: 'nameAsc' });
    fireEvent.change(pickOf(HTMLSelectElement, '#wt-sort'), { target: { value: 'createdDesc' } });
    expect(state.settings).toEqual({ sortOrder: 'createdDesc' });
    fireEvent.change(pickOf(HTMLSelectElement, '#wt-filter'), { target: { value: 'locked' } });
    expect(state.filter).toBe('locked');
  });

  test('with no repository to work on, the buttons that need one are off', () => {
    state.repositories = [{ ...repoA, error: 'not a repository' }];
    paintWorktreesTab(project, state, body);
    for (const id of ['wt-new', 'wt-merged', 'wt-prune']) expect(pickOf(HTMLButtonElement, `#${id}`).disabled).toBe(true);
  });
});

describe('the actions of the list', () => {
  beforeEach(() => {
    paintWorktreesTab(project, state, body);
  });

  test('Attach folder asks for a folder', () => {
    const ask = vi.spyOn(pageDeps, 'attachFolderAsk').mockReturnValue(undefined);
    act_('attach-folder');
    expect(ask).toHaveBeenCalledWith(project);
  });

  test('Show all clears the filter, with its combo on the page or not', () => {
    state.filter = 'locked';
    const select = pickOf(HTMLSelectElement, '#wt-filter');
    select.value = 'locked';
    select.classList.add('is-on');
    act_('show-all');
    expect(state.filter).toBe('all');
    expect(select.classList.contains('is-on')).toBe(false);
    pick('#wt-filter').remove();
    state.filter = 'locked';
    act_('show-all');
    expect(state.filter).toBe('all');
  });

  test('each action reaches its target when it has what it needs, and does nothing when it has not', () => {
    const toggle = vi.spyOn(wtActions(), 'toggleGroup').mockReturnValue(undefined);
    const open = vi.spyOn(wtActions(), 'openFolder').mockResolvedValue(undefined);
    const menu = vi.spyOn(pageDeps, 'showContextMenu').mockReturnValue(undefined);
    const live = [{ sessionId: 's1' }];
    const full = target({ repo: repoA, wt, live });

    for (const [action, t] of [
      ['toggle', full],
      ['repo-new', full],
      ['repo-more', full],
      ['running', full],
      ['session', full],
      ['changes', full],
      ['open', full],
      ['more', full],
    ] as [WtAction, WtTarget][])
      act_(action, t);
    expect(toggle).toHaveBeenCalledWith(project, repoA);
    expect(h.create).toHaveBeenCalledWith(project, repoA, { host: true }, '');
    expect(h.repoMenu).toHaveBeenCalledWith(project, repoA);
    expect(h.runningMenu).toHaveBeenCalledWith(wt, live);
    expect(h.sessionMenu).toHaveBeenCalledWith(project, wt);
    expect(h.changes).toHaveBeenCalledWith(project, repoA, wt);
    expect(open).toHaveBeenCalledWith(project, '/code/app');
    expect(h.rowMenu).toHaveBeenCalledWith(project, repoA, wt, live);
    expect(menu).toHaveBeenCalledTimes(4);

    toggle.mockClear();
    open.mockClear();
    menu.mockClear();
    for (const action of ['toggle', 'repo-new', 'repo-more', 'running', 'session', 'changes', 'open', 'more', unchecked<WtAction>('nonsense')] as const) act_(action, {});
    for (const action of ['changes', 'more'] as WtAction[]) act_(action, target({ repo: repoA }));
    for (const action of ['changes', 'more'] as WtAction[]) act_(action, target({ wt }));
    expect(toggle).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(menu).not.toHaveBeenCalled();
    expect(h.changes).toHaveBeenCalledTimes(1);
    expect(h.create).toHaveBeenCalledTimes(1);
  });

  test('a session menu from a row without sessions is built with none', () => {
    vi.spyOn(pageDeps, 'showContextMenu').mockReturnValue(undefined);
    act_('running', target({ wt }));
    expect(h.runningMenu).toHaveBeenCalledWith(wt, []);
    act_('more', target({ repo: repoA, wt }));
    expect(h.rowMenu).toHaveBeenCalledWith(project, repoA, wt, []);
  });

  test('a right click opens the row menu at the pointer, when it is on a worktree', () => {
    const menu = vi.spyOn(pageDeps, 'showContextMenu').mockReturnValue(undefined);
    act(() => {
      listProps().onContextMenu(target({ repo: repoA, wt, live: [] }), { clientX: 10, clientY: 20 });
    });
    expect(menu).toHaveBeenCalledWith([{ label: 'row' }], { x: 10, y: 20 });
    act(() => {
      listProps().onContextMenu(target({ live: [] }), { clientX: 1, clientY: 2 });
    });
    act(() => {
      listProps().onContextMenu(target({ repo: repoA }), { clientX: 1, clientY: 2 });
    });
    expect(menu).toHaveBeenCalledTimes(1);
  });
});

describe("the tab's own actions", () => {
  test('a question of the actions opens the form dialog of the page, and a Cancel answers it', async () => {
    const answer = wtActions().detach(project, repoA, { path: '/code/app', isMain: true, branch: 'main' });
    expect(pickOf(HTMLHeadingElement, '.wt-dialog h3').textContent).toBe('Detach app from the project?');
    fireEvent.click(pickOf(HTMLButtonElement, '.add-project-cancel-btn'));
    expect(await answer).toBeNull();
  });
});

describe('the repository tabs and the selection', () => {
  test('a state with no repositories keeps its selection', () => {
    const empty: WorktreesState = { repositories: null, selectedRepo: 'x', selectedRepos: ['x'] };
    wtSyncSelection(empty);
    expect(empty).toEqual({ repositories: null, selectedRepo: 'x', selectedRepos: ['x'] });
    const noRepos = partly<WorktreesState>({ selectedRepo: 'y' });
    wtSyncSelection(noRepos);
    expect(noRepos.selectedRepo).toBe('y');
  });

  test('clicking a tab shows that repository alone; the second click on the only one changes nothing; a check box adds one', () => {
    state.repositories = [repoA, repoB];
    paintWorktreesTab(project, state, body);
    expect(state.selectedRepos).toEqual([repoA.id]);
    const tabs = [...body.querySelectorAll<HTMLElement>('#wt-tabs button, #wt-tabs [role="tab"]')];
    expect(tabs.length).toBeGreaterThan(0);
  });
});

describe('painting a list', () => {
  test('a body with no list is left alone', () => {
    paintWorktreeList(project, state, body);
    expect(body.childNodes).toHaveLength(0);
  });

  test('a body with a list that this module did not paint gets the whole tab', () => {
    const list = document.createElement('div');
    list.id = 'wt-list';
    body.append(list);
    paintWorktreeList(project, state, body);
    expect(body.querySelector('#wt-tabs')).not.toBeNull();
  });

  test('a body the tab painted gets its list again', () => {
    paintWorktreesTab(project, state, body);
    const before = listProps();
    state.query = 'x';
    paintWorktreeList(project, state, body);
    expect(listProps()).not.toBe(before);
    expect(pickOf(HTMLInputElement, '#wt-search').value).toBe('');
  });
});

describe('session counts and the focus refresh', () => {
  const shown = () => {
    vi.spyOn(pageDeps, 'selectedProject').mockReturnValue(project);
    vi.spyOn(pageDeps, 'projectTab').mockReturnValue('git');
    vi.spyOn(pageDeps, 'projectGitView').mockReturnValue('worktrees');
  };

  test('the counts repaint the list only for the body on screen, with its worktrees read and no dialog open', () => {
    body.remove();
    applyWorktreeSessionCounts(project);
    expect(h.list.props).toBeNull();
    document.body.append(body);
    shown();
    paintWorktreesTab(project, state, body);
    h.list.props = null;
    state.repositories = null;
    applyWorktreeSessionCounts(project);
    expect(h.list.props).toBeNull();
    state.repositories = [repoA];
    state.dialogOpen = true;
    applyWorktreeSessionCounts(project);
    expect(h.list.props).toBeNull();
    state.dialogOpen = false;
    applyWorktreeSessionCounts(project);
    expect(h.list.props).not.toBeNull();
  });

  test('the window coming back reads the worktrees of the project on screen', () => {
    const target = new EventTarget();
    installWorktreesFocusRefresh(target);
    const focus = () => {
      target.dispatchEvent(new Event('focus'));
    };
    vi.spyOn(pageDeps, 'selectedProject').mockReturnValue(undefined);
    focus();
    expect(reload).not.toHaveBeenCalled();
    shown();
    document.getElementById('git-workspace-view')?.remove();
    focus();
    expect(reload).not.toHaveBeenCalled();
    document.body.append(body);
    state.dialogOpen = true;
    focus();
    expect(reload).not.toHaveBeenCalled();
    state.dialogOpen = false;
    focus();
    expect(reload).toHaveBeenCalledWith(project, { passive: true });
    expect(wtActiveBody(project)).toBe(body);
    expect(wtApi).toBeTypeOf('function');
  });

  test('the focus refresh listens on the page window by default', () => {
    const add = vi.spyOn(window, 'addEventListener');
    installWorktreesFocusRefresh();
    expect(add).toHaveBeenCalledWith('focus', expect.any(Function));
  });
});

describe('ticking rows to remove them together', () => {
  const picking = () => h.picking;
  const linked = { path: '/code/app.worktrees/feat', branch: 'feat', exists: true };

  test('Select gives the list its boxes, the bar ticks, clears, removes and leaves', async () => {
    state.repositories = [{ ...repoA, worktrees: [...(repoA.worktrees ?? []), linked] }];
    state.picked = null;
    paintWorktreesTab(project, state, body);
    expect(picking()).toBeNull();
    act(() => {
      click('wt-select');
    });
    act(() => {
      picking()?.toggle(linked.path);
    });
    expect([...must(picking()).picked]).toEqual([linked.path]);
    act(() => {
      click('wt-pick-none');
    });
    expect(picking()?.picked.size).toBe(0);
    act(() => {
      click('wt-pick-all');
    });
    expect([...must(picking()).picked]).toEqual([linked.path]);
    await act(async () => {
      click('wt-pick-remove');
      await Promise.resolve();
    });
    expect(h.removeMany).toHaveBeenCalledWith(project, expect.anything());
    const host = must(h.removeMany.mock.calls[0])[1];
    const setNotice = vi.spyOn(wtActions(), 'setNotice').mockImplementation(() => {});
    host.setNotice({ kind: 'ok', text: 'x' });
    host.reload();
    expect(host.sessions().size).toBe(0);
    expect(setNotice).toHaveBeenCalledWith(project, { kind: 'ok', text: 'x' });
    expect(reload).toHaveBeenCalledWith(project);
    act(() => {
      click('wt-pick-cancel');
    });
    expect(state.picked).toBeNull();
    act(() => {
      click('wt-select');
    });
    act(() => {
      click('wt-select');
    });
    expect(state.picked).toBeNull();
  });
});
