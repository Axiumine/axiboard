// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ProjectList.tsx, the cases the golden scenarios of the list do not reach: a row the tree does not hold (it takes no click), a search
// session the tree does not hold, a track heading's own menu, archived sessions in a drawer, an entry the list does not know.
import { act, render } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { first, must } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return {
    later: { projectPath: 'later', sessions: [] },
    env: spyBag('ArchivedSection', 'SessionRow', 'archivedSessionsOf', 'chooseProjectIcon', 'findTreeProject', 'launchFromTrack', 'leaveOutOfSearch', 'projectSessionsAll', 'projectsUi', 'searchMatchIds', 'selectSession', 'showContextMenu', 'showNewSessionMenu', 'visibleSessionCount'),
    model: spyBag('groupSessions', 'otherFolderOpen', 'paneGroupMode', 'sessionsWithoutProject'),
    render: spyBag('refreshProjectDrawer', 'refreshProjectDrawers', 'renderProjectList', 'selectProject', 'toggleOtherSessions', 'toggleProjectDrawer'),
    menus: spyBag('projectMenuItems', 'sessionMenuItems', 'showNewSessionMenu', 'trackMenuItems'),
    rows: spyBag('map', 'toggleProjectStar'),
  };
});

vi.mock('./list-env', () => ({ E: bags.env, standIn: (_name: string, fn: unknown) => fn }));
vi.mock('./drawers-model', () => ({
  LATER_FOLDER: bags.later,
  NO_PROJECT: { id: '' },
  PANE_GROUP_LIMIT: 2,
  groupSessions: bags.model.groupSessions,
  otherFolderOpen: bags.model.otherFolderOpen,
  paneGroupMode: bags.model.paneGroupMode,
  sessionsWithoutProject: bags.model.sessionsWithoutProject,
}));
vi.mock('./drawers-render', () => ({
  refreshProjectDrawer: bags.render.refreshProjectDrawer,
  refreshProjectDrawers: bags.render.refreshProjectDrawers,
  selectProject: bags.render.selectProject,
  toggleOtherSessions: bags.render.toggleOtherSessions,
  toggleProjectDrawer: bags.render.toggleProjectDrawer,
}));
vi.mock('./list-rows', () => ({ toggleProjectStar: bags.rows.toggleProjectStar }));
vi.mock('./list-render', () => ({ renderProjectList: bags.render.renderProjectList }));
vi.mock('./menus-items', () => ({
  projectMenuItems: bags.menus.projectMenuItems,
  sessionMenuItems: bags.menus.sessionMenuItems,
  showNewSessionMenu: bags.menus.showNewSessionMenu,
  trackMenuItems: bags.menus.trackMenuItems,
}));
vi.mock('./order-drag', () => ({ setPinnedOrder: vi.fn(), setStarredOrder: vi.fn() }));
vi.mock('./order-row', () => ({ useOrderRow: () => ({ marks: '', props: {} }) }));
vi.mock('../sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));
vi.mock('../../theme/react', () => ({ usePainter: () => ({ style: (style: object) => style }) }));

import { OtherSessionsList, ProjectList, ProjectRowView, SearchSessionRow, SessionPaneList } from './ProjectList';
import type { ListModel } from './ProjectList';
import type { RowData } from './list-rows';
import type { PProject, PSession } from './types';
import { partly, unchecked } from '../../../../testing/stand-in';
import { wireProjects } from '../../app/wire/projects';

wireProjects();

const { env, model, menus } = bags;
const project = partly<PProject>({ id: 'p1', name: 'Alpha' });
const session = (sessionId: string, extra: Record<string, unknown> = {}): PSession => ({ sessionId, ...extra });

function SessionRowStub({ session: row, className, rowProps, children }: Readonly<{ session: PSession; className: string; rowProps?: Record<string, unknown>; children?: ReactNode }>): ReactElement {
  return (
    <div className={className} data-sid={row.sessionId} {...rowProps}>
      {children}
    </div>
  );
}

function rowData(extra: Partial<RowData> = {}): RowData {
  return {
    id: 'p1',
    project,
    bound: null,
    title: '/demo',
    name: 'Alpha',
    done: false,
    snoozed: false,
    expanded: false,
    markHtml: '<i class="mark"></i>',
    starred: false,
    starSvg: '<i></i>',
    stats: [],
    tail: '',
    subline: '',
    taskCount: 0,
    dotHtml: '<i class="dot"></i>',
    runningCount: 0,
    hasStatus: false,
    searching: false,
    ordered: false,
    ...extra,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  Object.assign(env, { SessionRow: SessionRowStub });
  Object.assign(env, { ArchivedSection: () => <div className="archived-section" /> });
  Object.assign(env, { projectsUi: { expandedLists: {}, otherFolders: {}, selectedProjectId: null } });
  Object.assign(env, { visibleSessionCount: 3 });
  Object.assign(env, { searchMatchIds: null });
  env.archivedSessionsOf.mockReturnValue([]);
  model.paneGroupMode.mockReturnValue('time');
});

describe('a project row the tree does not hold', () => {
  test('takes no click: not the row, the chevron, the square, the + or the leave-out button', () => {
    const { container } = render(<ProjectRowView data={rowData({ searching: true })} selected={false} />);
    for (const selector of ['.proj-row', '.proj-expand', '.mark', '.proj-new', '.proj-exclude-btn']) {
      act(() => {
        first(container, selector).click();
      });
    }
    expect(env.chooseProjectIcon).not.toHaveBeenCalled();
    expect(env.leaveOutOfSearch).not.toHaveBeenCalled();
    expect(env.showNewSessionMenu).not.toHaveBeenCalled();
    expect(bags.render.selectProject).not.toHaveBeenCalled();
  });

  test('one the tree holds leaves its project out of a search', () => {
    const { container } = render(<ProjectRowView data={rowData({ searching: true, bound: project })} selected />);
    act(() => {
      first(container, '.proj-exclude-btn').click();
    });
    expect(env.leaveOutOfSearch).toHaveBeenCalledWith({ projectId: 'p1' });
    expect(first(container, '.proj-row').classList.contains('selected')).toBe(true);
  });
});

describe('a project row the tree holds', () => {
  test("acts on the tree's copy of the project for its picture and its + menu, or on the row's own when the tree has none", () => {
    const copy = partly<PProject>({ id: 'p1', name: 'Copy' });
    const { container } = render(<ProjectRowView data={rowData({ bound: project })} selected={false} />);
    env.findTreeProject.mockReturnValue(copy);
    act(() => {
      first(container, '.mark').click();
    });
    expect(env.chooseProjectIcon).toHaveBeenLastCalledWith(copy);
    act(() => {
      first(container, '.proj-new').click();
    });
    expect(menus.showNewSessionMenu).toHaveBeenLastCalledWith(copy, null, first(container, '.proj-new'));
    env.findTreeProject.mockReturnValue(null);
    act(() => {
      first(container, '.mark').click();
    });
    expect(env.chooseProjectIcon).toHaveBeenLastCalledWith(project);
    act(() => {
      first(container, '.proj-new').click();
    });
    expect(menus.showNewSessionMenu).toHaveBeenLastCalledWith(project, null, first(container, '.proj-new'));
  });
});

describe('SearchSessionRow', () => {
  test('a session of a project the tree no longer holds is a row with no click and no leave-out', () => {
    env.findTreeProject.mockReturnValue(null);
    const { container } = render(<SearchSessionRow project={project} session={session('s1')} />);
    act(() => {
      first(container, '.proj-search-session').click();
    });
    act(() => {
      first(container, '.proj-search-exclude').click();
    });
    expect(env.selectSession).not.toHaveBeenCalled();
    expect(env.leaveOutOfSearch).not.toHaveBeenCalled();
  });

  test('a session the tree still holds opens on a click, has a menu and leaves the search', () => {
    const found = session('s1');
    env.findTreeProject.mockReturnValue(project);
    env.projectSessionsAll.mockReturnValue([session('s0'), found]);
    menus.sessionMenuItems.mockReturnValue([{ label: 'Rename' }]);
    const { container } = render(<SearchSessionRow project={project} session={session('s1')} />);
    const row = first(container, '.proj-search-session');
    act(() => {
      row.click();
    });
    expect(env.selectSession).toHaveBeenCalledWith(found);
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 3, clientY: 4 });
    act(() => {
      row.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(env.showContextMenu).toHaveBeenCalledWith([{ label: 'Rename' }], { x: 3, y: 4 });
    act(() => {
      first(container, '.proj-search-exclude').click();
    });
    expect(env.leaveOutOfSearch).toHaveBeenCalledWith({ sessionId: 's1' });
  });
});

describe('SessionPaneList', () => {
  const group = (extra: Record<string, unknown>): Record<string, unknown> => ({ key: 'g', title: 'Group', sessions: [], ...extra });

  test('a track heading has its own menu under the pointer, and a plus that starts a session in the track', () => {
    const track = { id: 't1', name: 'Alpha track' };
    model.groupSessions.mockReturnValue([group({ key: 't1', title: 'Alpha track', plus: true, track, sessions: [session('a')] })]);
    menus.trackMenuItems.mockReturnValue([{ label: 'Rename track' }]);
    const { container } = render(<SessionPaneList project={project} />);
    const heading = first(container, '.pane-sec');
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 7, clientY: 8 });
    act(() => {
      heading.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(menus.trackMenuItems).toHaveBeenCalledWith(project, track);
    expect(env.showContextMenu).toHaveBeenCalledWith([{ label: 'Rename track' }], { x: 7, y: 8 });
    expect(first(container, '.pane-sec-plus').title).toBe('New session in Alpha track');
    act(() => {
      first(container, '.pane-sec-plus').click();
    });
    expect(env.launchFromTrack).toHaveBeenCalledWith(project, track, first(container, '.pane-sec-plus'));
  });

  test('marks the archived sessions of a group, and lists the archived section of the drawer', () => {
    model.groupSessions.mockReturnValue([group({ sessions: [session('a'), session('b', { archived: true })] })]);
    env.archivedSessionsOf.mockReturnValue([session('x')]);
    const { container } = render(<SessionPaneList project={project} />);
    const rows = [...container.querySelectorAll<HTMLElement>('[data-sid]')];
    expect(rows.map((row) => row.className)).toEqual(['pane-session', 'pane-session pane-session--archived']);
    expect(container.querySelector('.archived-section')).not.toBeNull();
  });

  test('says there are no sessions for a drawer with no group', () => {
    model.groupSessions.mockReturnValue([]);
    const { container } = render(<SessionPaneList project={project} />);
    expect(first(container, '.pane-empty').textContent).toBe('No sessions yet.');
  });
});

describe('OtherSessionsList', () => {
  test('lists the sessions of an open folder, the archived ones marked, and the older ones behind a button', () => {
    model.sessionsWithoutProject.mockReturnValue([
      { folder: { projectPath: '/demo/loose' }, sessions: [session('a'), session('b', { archived: true }), session('c'), session('d')] },
      { folder: { projectPath: '/demo/shut' }, sessions: [session('z')] },
    ]);
    model.otherFolderOpen.mockImplementation((folder: { projectPath: string }) => folder.projectPath === '/demo/loose');
    const { container } = render(<OtherSessionsList rev={1} />);
    const rows = [...container.querySelectorAll<HTMLElement>('[data-sid]')];
    expect(rows.map((row) => row.className)).toEqual(['pane-session', 'pane-session pane-session--archived', 'pane-session']);
    act(() => {
      first(container, '.pane-more').click();
    });
    expect(first(container, '.pane-more').textContent).toBe('+ 1 older');
    expect(env.projectsUi).toMatchObject({ expandedLists: { 'other:/demo/loose': true } });
    expect(bags.render.refreshProjectDrawers).toHaveBeenCalledTimes(1);
  });

  test('those set aside have a heading that is no folder: no path, and no session to start', () => {
    model.sessionsWithoutProject.mockReturnValue([
      { folder: { projectPath: '/demo/loose' }, sessions: [session('a')] },
      { folder: bags.later, sessions: [session('z')] },
    ]);
    model.otherFolderOpen.mockReturnValue(true);
    const { container } = render(<OtherSessionsList rev={1} />);
    const heads = [...container.querySelectorAll<HTMLElement>('.pane-sec--folder')];
    expect(heads.map((head) => [head.querySelector('.pane-sec-title')?.textContent, head.title, head.querySelector('.pane-sec-plus') !== null])).toEqual([
      ['demo/loose', '/demo/loose', true],
      ['Later', 'Set aside until later', false],
    ]);
  });
});

describe('ProjectList', () => {
  const emptyModel = (entries: ListModel['entries']): ListModel => partly<ListModel>({ entries, rows: new Map(), drawers: new Map(), searchRows: new Map() });

  test('draws nothing for an entry it does not know, nor for a search row that is not there', () => {
    Object.assign(env, { projectsUi: { selectedProjectId: null } });
    const { container } = render(<ProjectList model={emptyModel(unchecked([{ kind: 'unknown' }, { kind: 'search', key: 'missing' }]))} />);
    expect(container.childNodes).toHaveLength(0);
  });

  test('draws the search row it has', () => {
    Object.assign(env, { projectsUi: { selectedProjectId: null } });
    const searchRows = new Map([['k', <div key="k" className="found-row" />]]);
    const { container } = render(<ProjectList model={{ ...emptyModel([{ kind: 'search', key: 'k' }]), searchRows }} />);
    expect(must(container.querySelector('.found-row'))).not.toBeNull();
  });
});
