// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// renderProjects and renderFlatSessions: the model on screen, and what the commit remembers of it.
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { SidebarFolder, SidebarSession } from '../types';
import type { SidebarUi } from './ui-state';
import type { ItemData, SessionRowData, SessionsListData, SessionsModel } from './model';

const env = vi.hoisted(() => ({
  sessionListPrefs: { groupByFolders: true },
  activeSessionId: null as string | null,
  sessionMap: new Map<string, SidebarSession>(),
  sidebarContent: document.body,
  sortedOrder: [] as unknown[],
  searchMatchIds: null as Set<string> | null,
  openSessions: new Map<string, { terminal: { focus(): void } }>(),
  saveExpandedSlugs: vi.fn(),
}));
interface TreeProps {
  bound: Map<string, SidebarSession | undefined>;
  ui: SidebarUi;
  generation: number;
}
const mountIsland = vi.hoisted(() => vi.fn<(container: HTMLElement, element: ReactElement<TreeProps>, options: unknown) => void>());
/** The props the last draw gave the tree. */
const treeProps = (call = 0): TreeProps => {
  const element = mountIsland.mock.calls.at(call)?.[1];
  if (!element) throw new Error('nothing was drawn');
  return element.props;
};
const models = vi.hoisted(() => ({ projectsModel: vi.fn(), flatModel: vi.fn(), agentsModel: vi.fn<(...asked: unknown[]) => unknown>(), view: 'sessions' }));

vi.mock('./env', () => ({ env }));
vi.mock('../../../app/mount', () => ({ mountIsland }));
vi.mock('./SessionsTree', () => ({ SessionsTree: () => null }));
vi.mock('./model-agents', () => ({ agentsModel: models.agentsModel }));
vi.mock('../list-view', () => ({ shownView: () => models.view }));
vi.mock('./model', () => ({
  projectsModel: models.projectsModel,
  flatModel: models.flatModel,
  rowsOf: (item: ItemData) => (item.kind === 'session' ? [item] : item.ordered),
}));

import { getSidebarSearchShown, renderFlatSessions, renderProjects, resetSidebarUi, setSidebarSearchShown, sidebarUi } from './render';
import { unchecked } from '../../../../../testing/stand-in';

const row = (sessionId: string): SessionRowData => unchecked<SessionRowData>({ kind: 'session', id: 'si-' + sessionId, sessionId, active: false });
const slug = (id: string, rows: SessionRowData[], expanded = false): ItemData => unchecked<ItemData>({ kind: 'slug', id, expanded, ordered: rows });
const listOf = (visible: ItemData[], older: ItemData[] = []): SessionsListData => unchecked<SessionsListData>({ visible, older });

function model(parts: Partial<SessionsModel> & { folders?: unknown; flat?: unknown } = {}): SessionsModel {
  return { folders: null, flat: null, sortedOrder: [{ projectPath: '/p', itemIds: ['si-a'] }], shown: [], ids: new Set(), keys: new Set(), ...parts };
}

let container: HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  models.view = 'sessions';
  document.body.innerHTML = '';
  container = document.createElement('div');
  document.body.append(container);
  env.sessionListPrefs = { groupByFolders: true };
  env.activeSessionId = null;
  env.sessionMap = new Map();
  env.sidebarContent = container;
  env.sortedOrder = [];
  env.searchMatchIds = null;
  env.openSessions = new Map();
  resetSidebarUi();
  setSidebarSearchShown([]);
});

test('the shown sessions of a search are kept where the search bar reads them', () => {
  const shown = [{ sessionId: 'a' }] as SidebarSession[];
  setSidebarSearchShown(shown);
  expect(getSidebarSearchShown()).toBe(shown);
});

test('resetSidebarUi starts from a new state', () => {
  const before = sidebarUi;
  resetSidebarUi();
  expect(sidebarUi).not.toBe(before);
});

describe('renderProjects', () => {
  test('grouped by folders it draws the folders model', () => {
    const projects: SidebarFolder[] = [{ projectPath: '/p', sessions: [] }];
    models.projectsModel.mockReturnValue(model());
    renderProjects(projects, true);
    expect(models.projectsModel).toHaveBeenCalledWith(projects, true);
    expect(models.flatModel).not.toHaveBeenCalled();
    expect(mountIsland).toHaveBeenCalledOnce();
    expect(mountIsland.mock.calls[0]?.[0]).toBe(container);
    expect(mountIsland.mock.calls[0]?.[2]).toEqual({ sync: true });
  });

  test('by agent it draws the sessions of each agent, whatever the grouping', () => {
    models.view = 'agents';
    models.agentsModel.mockReturnValue(model({ agents: unchecked<never>([{ list: listOf([row('a')], [row('b')]) }]) }));
    renderProjects([], true);
    expect(models.agentsModel).toHaveBeenCalledOnce();
    expect(models.agentsModel.mock.calls[0]?.slice(0, 2)).toEqual([[], true]);
    expect(models.projectsModel).not.toHaveBeenCalled();
    expect([...treeProps().bound.keys()]).toEqual(['a', 'b']);
  });

  test('without the grouping it draws the flat list', () => {
    env.sessionListPrefs = { groupByFolders: false };
    models.flatModel.mockReturnValue(model());
    renderProjects([], false);
    expect(models.flatModel).toHaveBeenCalledWith([], false);
    expect(models.projectsModel).not.toHaveBeenCalled();
  });
});

describe('renderFlatSessions', () => {
  test('draws the flat model with the rows bound to the page records', () => {
    const a = { sessionId: 'a' } as SidebarSession;
    env.sessionMap = new Map([['a', a]]);
    models.flatModel.mockReturnValue(model({ flat: listOf([row('a'), row('b')]) }));
    renderFlatSessions([]);
    const props = treeProps();
    expect([...props.bound]).toEqual([
      ['a', a],
      ['b', undefined],
    ]);
    expect(props.ui).toBe(sidebarUi);
    expect(props.generation).toBeGreaterThan(0);
  });

  test('every render has a number of its own', () => {
    models.flatModel.mockReturnValue(model());
    renderFlatSessions([]);
    renderFlatSessions([]);
    expect(treeProps(1).generation).toBe(treeProps(0).generation + 1);
  });

  test('the order is kept for the next render, and a search keeps what it showed', () => {
    const shown = [{ sessionId: 'a' }] as SidebarSession[];
    const next = model({ shown });
    models.flatModel.mockReturnValue(next);
    renderFlatSessions([]);
    expect(env.sortedOrder).toBe(next.sortedOrder);
    expect(getSidebarSearchShown()).toEqual([]);
    env.searchMatchIds = new Set(['a']);
    renderFlatSessions([]);
    expect(getSidebarSearchShown()).toBe(shown);
  });

  test('the folders of the model are walked too, with their worktrees', () => {
    const folder = { list: listOf([row('f1')], [row('f2')]), worktrees: [{ list: listOf([row('w1')], [row('w2')]) }] };
    models.projectsModel.mockReturnValue(model({ folders: unchecked<never>([folder]) }));
    renderProjects([]);
    expect([...treeProps().bound.keys()]).toEqual(['f1', 'f2', 'w1', 'w2']);
  });
});

describe('the active session', () => {
  test('its row is marked active', () => {
    env.activeSessionId = 'b';
    const rows = [row('a'), row('b')];
    models.flatModel.mockReturnValue(model({ flat: listOf(rows) }));
    renderFlatSessions([]);
    expect(rows.map((r) => r.active)).toEqual([false, true]);
  });

  test('a session that is not in the list marks no row', () => {
    env.activeSessionId = 'gone';
    const rows = [row('a')];
    models.flatModel.mockReturnValue(model({ flat: listOf(rows) }));
    renderFlatSessions([]);
    expect(rows[0]?.active).toBe(false);
  });

  test('a collapsed slug group holding it opens, and the open groups are saved', () => {
    env.activeSessionId = 'b';
    const group = slug('slug-x', [row('a'), row('b')]);
    models.flatModel.mockReturnValue(model({ flat: listOf([group]) }));
    sidebarUi.setCollapsed('slug-x', true);
    renderFlatSessions([]);
    expect(sidebarUi.isCollapsed('slug-x')).toBe(false);
    expect(env.saveExpandedSlugs).toHaveBeenCalledOnce();
  });

  test('a slug group that is open already is left alone', () => {
    env.activeSessionId = 'b';
    models.flatModel.mockReturnValue(model({ flat: listOf([slug('slug-x', [row('b')], true)]) }));
    renderFlatSessions([]);
    expect(env.saveExpandedSlugs).not.toHaveBeenCalled();
  });

  test('a session that is in no group opens none', () => {
    env.activeSessionId = 'b';
    models.flatModel.mockReturnValue(model({ flat: listOf([row('b'), slug('slug-x', [row('a')])]) }));
    sidebarUi.setCollapsed('slug-x', true);
    renderFlatSessions([]);
    expect(sidebarUi.isCollapsed('slug-x')).toBe(true);
    expect(env.saveExpandedSlugs).not.toHaveBeenCalled();
  });
});

describe('the terminal focus after a draw', () => {
  const focus = vi.fn();
  beforeEach(() => {
    focus.mockClear();
    env.activeSessionId = 'a';
    env.openSessions = new Map([['a', { terminal: { focus } }]]);
    models.flatModel.mockReturnValue(model({ flat: listOf([row('a')]) }));
  });

  test('goes back to the terminal of the active session', () => {
    renderFlatSessions([]);
    expect(focus).toHaveBeenCalledOnce();
  });

  test('stays where it is when the session has no terminal open', () => {
    env.openSessions = new Map();
    renderFlatSessions([]);
    expect(focus).not.toHaveBeenCalled();
  });

  test('stays where it is when no session is active', () => {
    env.activeSessionId = null;
    renderFlatSessions([]);
    expect(focus).not.toHaveBeenCalled();
  });

  test.each([
    ['an input', () => document.createElement('input')],
    ['a textarea', () => document.createElement('textarea')],
    [
      'an editable element',
      () => {
        const el = document.createElement('div');
        Object.defineProperty(el, 'isContentEditable', { value: true });
        el.tabIndex = 0;
        return el;
      },
    ],
    [
      'a dialog',
      () => {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        const button = document.createElement('button');
        overlay.append(button);
        document.body.append(overlay);
        return button;
      },
    ],
  ])('stays where it is while the user is in %s', (_name, make) => {
    const typing = make();
    if (!typing.isConnected) document.body.append(typing);
    typing.focus();
    renderFlatSessions([]);
    expect(focus).not.toHaveBeenCalled();
  });

  test('goes back when the focus is on a plain element', () => {
    const button = document.createElement('button');
    document.body.append(button);
    button.focus();
    renderFlatSessions([]);
    expect(focus).toHaveBeenCalledOnce();
  });
});
