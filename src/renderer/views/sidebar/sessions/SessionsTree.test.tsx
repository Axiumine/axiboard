// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab's tree: folders with their worktrees, slug groups, the "+ N older" list, and what their headers do.
import { act, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { SidebarSession } from '../types';
import type { ShownModel } from './later';
import type { SessionRowData } from './model';
import { fakeEnv, folderData, folderModel, listData, rowData, sessionData, slugData, worktreeData } from './sessions-fixtures.scenarios';

vi.mock('./env', async () => ({ env: (await import('./sessions-fixtures.scenarios')).fakeEnv }));
const actions = vi.hoisted(() => ({
  archiveFolderSessions: vi.fn(() => Promise.resolve(true)),
  archiveGroupSessions: vi.fn(() => Promise.resolve()),
  archiveOlderSessions: vi.fn(() => Promise.resolve()),
  hideWorktree: vi.fn(() => Promise.resolve(true)),
}));
vi.mock('./actions', () => actions);
const agentPage = vi.hoisted(() => ({ useAgentNow: vi.fn() }));
vi.mock('../../agent-profiles/session-agent', () => ({ ...agentPage, SessionAgentMark: ({ session }: { session: { agentId: string } }) => createElement('i', { className: 'agent-mark' }, session.agentId) }));
vi.mock('./SessionRow', () => ({
  SessionRow: ({ row, bound, generation }: { row: SessionRowData; bound: SidebarSession | undefined; generation: number }) => createElement('div', { className: 'session-item', id: row.id, 'data-bound': bound?.sessionId ?? 'none', 'data-generation': generation }),
}));

import { SessionsTree } from './SessionsTree';
import { SidebarUi } from './ui-state';
import { unchecked } from '../../../../../testing/stand-in';

let ui: SidebarUi;

function model(parts: Partial<ShownModel>): ShownModel {
  return { folders: null, flat: null, sortedOrder: [], shown: [], ids: new Set(), keys: new Set(), ...parts };
}

function draw(parts: Partial<ShownModel>, bound = new Map<string, SidebarSession | undefined>()) {
  return render(<SessionsTree model={model(parts)} ui={ui} bound={bound} generation={3} />);
}

function find(container: HTMLElement, selector: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(selector);
  if (!found) throw new Error('nothing matches ' + selector);
  return found;
}

const ids = (container: HTMLElement, selector: string) => [...container.querySelectorAll(selector)].map((el) => el.id);

beforeEach(() => {
  vi.clearAllMocks();
  fakeEnv.reset();
  ui = new SidebarUi();
});

describe('the lists', () => {
  test('nothing in the model, nothing drawn', () => {
    expect(draw({}).container.innerHTML).toBe('');
  });

  test("the flat list draws its rows, and the page's record of each session goes to its row", () => {
    const a = sessionData('a');
    const { container } = draw({ flat: listData('flat', 'flat', [rowData('a'), rowData('b')]) }, new Map([['a', a]]));
    const list = find(container, '#sessions-flat');
    expect(list.className).toBe('project-sessions flat-sessions');
    expect([...list.querySelectorAll('.session-item')].map((el) => [el.id, unchecked<HTMLElement>(el).dataset.bound, unchecked<HTMLElement>(el).dataset.generation])).toEqual([
      ['si-a', 'a', '3'],
      ['si-b', 'none', '3'],
    ]);
  });

  test('a list with older rows has a toggle that opens them, and an archive button that does not', () => {
    const list = listData('flat', 'flat', [rowData('a')], [rowData('o1'), rowData('o2', { session: sessionData('o2', { archived: 1 }) })]);
    const { container } = draw({ flat: list });
    const toggle = find(container, '#older-flat');
    const older = find(container, '#older-list-flat');
    expect(toggle.querySelector('.sessions-more-label')?.textContent).toBe('+ 1 older');
    expect(toggle.className).toBe('sessions-more-toggle');
    expect(older.style.display).toBe('none');
    expect(ids(older, '.session-item')).toEqual(['si-o1', 'si-o2']);
    fireEvent.click(toggle);
    expect(find(container, '#older-flat').className).toBe('sessions-more-toggle expanded');
    expect(find(container, '#older-flat .sessions-more-label').textContent).toBe('- hide older');
    expect(find(container, '#older-list-flat').style.display).toBe('');
    fireEvent.click(find(container, '#older-flat'));
    expect(find(container, '#older-list-flat').style.display).toBe('none');
    fireEvent.click(find(container, '.sessions-older-archive-btn'));
    expect(actions.archiveOlderSessions).toHaveBeenCalledWith(['o1', 'o2']);
    expect(ui.isOlderOpen('older-flat')).toBe(false);
  });

  test('a click that lands on the older archive button leaves the toggle alone', () => {
    const { container } = draw({ flat: listData('flat', 'flat', [rowData('a')], [rowData('o1')]) });
    const toggle = find(container, '#older-flat');
    const inner = document.createElement('span');
    inner.className = 'sessions-older-archive-btn';
    toggle.append(inner);
    fireEvent.click(inner);
    expect(ui.isOlderOpen('older-flat')).toBe(false);
  });

  test('those set aside are last, under a heading that folds', () => {
    const { container } = draw({ flat: listData('flat', 'flat', [rowData('a')]), later: listData('later', 'flat', [rowData('b')]) });
    expect(ids(container, '.session-item')).toEqual(['si-a', 'si-b']);
    expect(ids(find(container, '.later-group'), '.session-item')).toEqual(['si-b']);
    const heading = find(container, '#ph-later');
    expect(heading.querySelector('.project-name')?.textContent).toBe('Later');
    fireEvent.click(heading);
    expect([heading.className, ui.isCollapsed('ph-later')]).toEqual(['project-header later-header collapsed', true]);
    fireEvent.click(heading);
    expect(ui.isCollapsed('ph-later')).toBe(false);
  });

  test('a list with no older rows has no toggle', () => {
    const { container } = draw({ flat: listData('flat', 'flat', [rowData('a')]) });
    expect(container.querySelector('.sessions-more-toggle')).toBeNull();
    expect(container.querySelector('.sessions-older')).toBeNull();
  });
});

describe('a folder', () => {
  const project = folderData('/work/demo', [sessionData('a')]);

  function folderView(extra = {}, listExtra: Partial<ReturnType<typeof folderModel>> = {}) {
    const folder = folderModel('demo', listData('demo', 'folder', [rowData('a')]), { project, title: '/work/demo', shortName: 'work/demo', ...extra, ...listExtra });
    return draw({ folders: [folder] });
  }

  test('its header, name and list', () => {
    const { container } = folderView();
    const header = find(container, '#ph-demo');
    expect(header.className).toBe('project-header');
    expect(header.title).toBe('/work/demo');
    expect(find(container, '.project-name').textContent).toBe('work/demo');
    expect(find(container, '#demo .project-sessions').id).toBe('sessions-demo');
    expect(container.querySelector('.project-worktree-icon')).toBeNull();
    expect(container.querySelector('.project-task-btn')).toBeNull();
    expect(ids(container, '.session-item')).toEqual(['si-a']);
  });

  test('a folder inside a project and a checkout mark their header', () => {
    const { container } = folderView({ inProject: true, branchMark: true });
    expect(find(container, '#ph-demo').className).toBe('project-header project-header--in-project');
    expect(container.querySelector('.project-worktree-icon svg')).not.toBeNull();
  });

  test('a folder collapsed in the state of the list starts collapsed', () => {
    ui.setCollapsed('ph-demo', true);
    expect(find(folderView().container, '#ph-demo').className).toBe('project-header collapsed');
  });

  test('a click on the header collapses and opens the folder', () => {
    const { container } = folderView();
    fireEvent.click(find(container, '#ph-demo'));
    expect(ui.isCollapsed('ph-demo')).toBe(true);
    expect(find(container, '#ph-demo').className).toBe('project-header collapsed');
    fireEvent.click(find(container, '#ph-demo'));
    expect(ui.isCollapsed('ph-demo')).toBe(false);
  });

  test('the header toggles by the class on screen: a class another script set decides', () => {
    const { container } = folderView();
    find(container, '#ph-demo').classList.add('collapsed');
    fireEvent.click(find(container, '#ph-demo'));
    expect(ui.isCollapsed('ph-demo')).toBe(false);
  });

  test.each(['.project-new-btn', '.project-archive-btn', '.project-settings-btn', '.project-schedule-btn', '.project-task-btn'])('a click that lands on %s leaves the collapse alone', (selector) => {
    const { container } = folderView();
    const header = find(container, '#ph-demo');
    const inner = document.createElement('span');
    inner.className = selector.slice(1);
    header.append(inner);
    fireEvent.click(inner);
    expect(ui.isCollapsed('ph-demo')).toBe(false);
  });

  test('the buttons of the header do their own thing and do not collapse it', () => {
    const { container } = folderView({
      taskButtonHtml: '<button class="project-task-btn">T</button>',
      scheduleButtonHtml: '<button class="project-schedule-btn">S</button>',
    });
    fireEvent.click(find(container, '.project-task-btn'));
    expect(fakeEnv.showTaskPopover).toHaveBeenCalledWith(project, find(container, '.project-task-btn'));
    fireEvent.click(find(container, '.project-schedule-btn'));
    expect(fakeEnv.showFolderScheduleMenu).toHaveBeenCalledWith('/work/demo', find(container, '.project-schedule-btn'));
    fireEvent.click(find(container, '.project-settings-btn'));
    expect(fakeEnv.openSettingsViewer).toHaveBeenCalledWith('project', '/work/demo');
    fireEvent.click(find(container, '.project-archive-btn'));
    expect(actions.archiveFolderSessions).toHaveBeenCalledWith('/work/demo', project.sessions);
    fireEvent.click(find(container, '.project-new-btn'));
    expect(fakeEnv.showNewSessionPopover).toHaveBeenCalledWith(project, find(container, '.project-new-btn'));
    expect(ui.isCollapsed('ph-demo')).toBe(false);
  });
});

describe('an agent', () => {
  const agents = () => [
    { id: 'agent-a1', agentId: 'a1', name: 'Old name', collapsed: false, list: listData('agent-a1', 'agent', [rowData('a')], [rowData('b')]) },
    { id: 'no-agent', agentId: null, name: 'No agent', collapsed: false, list: listData('no-agent', 'agent', [rowData('c')]) },
  ];
  beforeEach(() => {
    agentPage.useAgentNow.mockImplementation((id: string | null, name: string) => (id ? { name: 'Reviewer', role: 'Reads the code', title: 'Agent: Reviewer' } : { name, role: '', title: 'Sessions that no agent works in' }));
  });

  test('its header has its look, the name and the role of now, and how many sessions; those of no agent have a mark of their own', () => {
    const { container } = draw({ agents: agents() });
    const header = find(container, '#ph-agent-a1');
    expect([header.className, header.title]).toEqual(['project-header agent-header', 'Agent: Reviewer']);
    expect([find(header, '.project-name').textContent, find(header, '.agent-role').textContent, find(header, '.agent-count').textContent, find(header, '.agent-mark').textContent]).toEqual(['Reviewer', 'Reads the code', '2', 'a1']);
    expect(ids(container, '#agent-a1 .session-item')).toEqual(['si-a', 'si-b']);
    expect(find(container, '#agent-a1 .project-sessions').className).toBe('project-sessions');
    const none = find(container, '#ph-no-agent');
    expect([find(none, '.project-name').textContent, none.querySelector('.agent-role'), none.querySelector('.agent-mark')]).toEqual(['No agent', null, null]);
    expect(none.querySelector('.agent-none svg')).not.toBeNull();
  });

  test('a click on the header folds and opens it', () => {
    const { container } = draw({ agents: agents() });
    const header = find(container, '#ph-agent-a1');
    fireEvent.click(header);
    expect(header.className).toBe('project-header agent-header collapsed');
    fireEvent.click(header);
    expect(header.className).toBe('project-header agent-header');
  });
});

describe('a worktree under a folder', () => {
  const wt = worktreeData('feat', listData('feat', 'worktree', [rowData('w')]), { name: 'feat', taskButtonHtml: '<button class="project-task-btn">T</button>' });

  function worktreeView(extra = {}) {
    const folder = folderModel('demo', listData('demo', 'folder', [rowData('a')]), { worktrees: [{ ...wt, ...extra }] });
    return draw({ folders: [folder] });
  }

  test("its header, name, rows and the folder's rows after them", () => {
    const { container } = worktreeView();
    expect(find(container, '#feat.worktree-group .worktree-name').textContent).toBe('feat');
    expect(find(container, '#ph-feat').className).toBe('worktree-header');
    expect(find(container, '#sessions-feat').className).toBe('worktree-sessions');
    expect(ids(find(container, '#sessions-demo'), '.session-item')).toEqual(['si-a', 'si-w']);
  });

  test('a collapsed worktree starts collapsed, and the header collapses and opens it', () => {
    ui.setCollapsed('ph-feat', true);
    const { container } = worktreeView();
    expect(find(container, '#ph-feat').className).toBe('worktree-header collapsed');
    fireEvent.click(find(container, '#ph-feat'));
    expect(ui.isCollapsed('ph-feat')).toBe(false);
  });

  test.each(['.worktree-new-btn', '.worktree-hide-btn', '.project-task-btn'])('a click that lands on %s leaves the collapse alone', (selector) => {
    const { container } = worktreeView();
    const inner = document.createElement('span');
    inner.className = selector.slice(1);
    find(container, '#ph-feat').append(inner);
    fireEvent.click(inner);
    expect(ui.isCollapsed('ph-feat')).toBe(false);
  });

  test('its buttons hide it, open its tasks and start a session in it', () => {
    const { container } = worktreeView();
    fireEvent.click(find(container, '.worktree-hide-btn'));
    expect(actions.hideWorktree).toHaveBeenCalledWith(wt.project.projectPath);
    fireEvent.click(find(container, '#ph-feat .project-task-btn'));
    expect(fakeEnv.showTaskPopover).toHaveBeenCalledWith(wt.project, find(container, '#ph-feat .project-task-btn'));
    fireEvent.click(find(container, '.worktree-new-btn'));
    expect(fakeEnv.showNewSessionPopover).toHaveBeenCalledWith(wt.project, find(container, '.worktree-new-btn'));
    expect(ui.isCollapsed('ph-feat')).toBe(false);
  });

  test('a worktree without a task button has none', () => {
    const { container } = worktreeView({ taskButtonHtml: null });
    expect(container.querySelector('#ph-feat .project-task-btn')).toBeNull();
  });
});

describe('a slug group', () => {
  const [r1, r2, r3] = [rowData('s1'), rowData('s2'), rowData('s3')];

  function groupView(group: ReturnType<typeof slugData>) {
    return draw({ flat: listData('flat', 'flat', [group]) });
  }

  test('a group of sessions none of which runs lists them all, and its header says what is in it', () => {
    const { container } = groupView(slugData('slug-g', { all: [r1, r2] }, { folder: 'work/demo', name: 'My group', timeText: '5m ago' }));
    expect(find(container, '#slug-g').className).toBe('slug-group');
    expect(find(container, '.slug-group-name').textContent).toBe('My group');
    expect(find(container, '.slug-group-meta').textContent).toContain('2 sessions 5m ago');
    expect(find(container, '.slug-group-folder').title).toBe('work/demo');
    expect(find(container, '.slug-group-dot').className).toBe('slug-group-dot');
    expect(ids(find(container, '.slug-group-sessions'), '.session-item')).toEqual(['si-s1', 'si-s2']);
    expect(container.querySelector('.slug-group-more')).toBeNull();
  });

  test('a group with no folder label shows none', () => {
    const { container } = groupView(slugData('slug-g', { all: [r1, r2] }));
    expect(container.querySelector('.slug-group-folder')).toBeNull();
  });

  test('a group with a running session shows those first, then "+ N more" and the rest', () => {
    const { container } = groupView(slugData('slug-g', { promoted: [r1], rest: [r2, r3] }));
    expect(find(container, '#slug-g').className).toBe('slug-group has-promoted');
    expect(find(container, '.slug-group-dot').className).toBe('slug-group-dot running');
    expect(find(container, '#sgm-slug-g').textContent).toBe('+ 2 more');
    expect(ids(find(container, '#sgo-slug-g'), '.session-item')).toEqual(['si-s2', 'si-s3']);
    expect(ids(find(container, '.slug-group-sessions'), ':scope > .session-item')).toEqual(['si-s1']);
  });

  test('a group whose rows all run has no "more"', () => {
    const { container } = groupView(slugData('slug-g', { promoted: [r1, r2] }));
    expect(container.querySelector('.slug-group-more')).toBeNull();
    expect(container.querySelector('.slug-group-older')).toBeNull();
  });

  test('"+ N more" opens the group and saves it', () => {
    ui.setCollapsed('slug-g', true);
    const { container } = groupView(slugData('slug-g', { promoted: [r1], rest: [r2] }));
    expect(find(container, '#slug-g').className).toBe('slug-group collapsed has-promoted');
    fireEvent.click(find(container, '#sgm-slug-g'));
    expect(ui.isCollapsed('slug-g')).toBe(false);
    expect(fakeEnv.saveExpandedSlugs).toHaveBeenCalledOnce();
    expect(find(container, '#slug-g').className).toBe('slug-group has-promoted');
  });

  test('the header collapses and opens the group by the class on screen, and saves each time', () => {
    const { container } = groupView(slugData('slug-g', { all: [r1, r2] }));
    fireEvent.click(find(container, '.slug-group-header'));
    expect(ui.isCollapsed('slug-g')).toBe(true);
    expect(find(container, '#slug-g').className).toBe('slug-group collapsed');
    fireEvent.click(find(container, '.slug-group-header'));
    expect(ui.isCollapsed('slug-g')).toBe(false);
    expect(fakeEnv.saveExpandedSlugs).toHaveBeenCalledTimes(2);
  });

  test('the archive button archives the rows in the order they are on screen and does not collapse the group', () => {
    const { container } = groupView(slugData('slug-g', { promoted: [r1], rest: [r2] }));
    fireEvent.click(find(container, '.slug-group-archive-btn'));
    expect(actions.archiveGroupSessions).toHaveBeenCalledWith(['s1', 's2']);
    expect(ui.isCollapsed('slug-g')).toBe(false);
    expect(fakeEnv.saveExpandedSlugs).not.toHaveBeenCalled();
  });

  test('a click that lands on the archive button leaves the group alone', () => {
    const { container } = groupView(slugData('slug-g', { all: [r1, r2] }));
    const inner = document.createElement('span');
    inner.className = 'slug-group-archive-btn';
    find(container, '.slug-group-header').append(inner);
    fireEvent.click(inner);
    expect(ui.isCollapsed('slug-g')).toBe(false);
    expect(fakeEnv.saveExpandedSlugs).not.toHaveBeenCalled();
  });
});

test('a change of the state draws the tree again', () => {
  const folder = folderModel('demo', listData('demo', 'folder', [rowData('a')]));
  const { container } = draw({ folders: [folder] });
  act(() => {
    ui.setCollapsed('ph-demo', true);
  });
  expect(find(container, '#ph-demo').className).toBe('project-header collapsed');
});

describe('the groups of all the sessions', () => {
  test('the first row of a group has the heading of the group over it, with its count', () => {
    const flat = { ...listData('flat', 'flat', [rowData('a'), rowData('b')]), headings: { 'si-a': { title: 'Today', count: 2 } } };
    const { container } = draw({ flat });
    const headings = container.querySelectorAll('.sessions-heading');
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe('Today2');
    expect(headings[0]?.nextElementSibling?.id).toBe('si-a');
  });
});
