// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The + and ⋯ of a folder's or a project's group header in the Session Overview: which groups have them, what
// they open (the folder's New session popover, the project's menu, the folder's own menu with its tasks, schedules,
// settings, archive and worktree items) and the header that carries them, with its right click.
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { installBrowserParts, mocks, resetWorld } from '../../../../testing/overview-kit';
import { app } from '../../app/shell/state';
import type { MenuItem } from '../../ui/menu-model';
import * as groups from './groups';
import { queryOf } from '../../../../testing/test-dom';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireSessions();
wireShell();

beforeAll(installBrowserParts);
beforeEach(() => resetWorld());

const FOLDER = { group: { kind: 'folder', path: '/demo/alpha', key: '/demo/alpha', label: 'alpha' } };
const WORKTREE = '/demo/alpha/.claude/worktrees/spike';
const anchor = (): HTMLElement => document.createElement('button');
const items = (group: Parameters<typeof groups.overviewGroupMenuItems>[0], at: HTMLElement = anchor()): MenuItem[] => groups.overviewGroupMenuItems(group, at);
const itemOf = (list: MenuItem[], label: string): MenuItem => {
  const found = list.find((item) => item.label === label);
  if (!found) throw new Error(`No item "${label}" in ${list.map((item) => item.label).join(', ')}`);
  return found;
};

describe('which groups have the buttons', () => {
  test('a folder with a path and a project with an id do; every other group does not', () => {
    expect(groups.overviewGroupHasActions({ kind: 'folder', path: '/a' })).toBe(true);
    expect(groups.overviewGroupHasActions({ kind: 'folder' })).toBe(false);
    expect(groups.overviewGroupHasActions({ kind: 'project', projectId: 'p1' })).toBe(true);
    expect(groups.overviewGroupHasActions({ kind: 'project' })).toBe(false);
    expect(groups.overviewGroupHasActions({ kind: 'cli' })).toBe(false);
    expect(groups.overviewGroupHasActions(undefined)).toBe(false);
  });
});

describe('the folder of a group', () => {
  test('is the Sessions list entry with its tasks, or one made up for it', () => {
    const listed = { projectPath: '/demo/alpha', hasTaskFile: true };
    mocks.findProject.mockReturnValueOnce(listed);
    expect(groups.overviewGroupFolder({ path: '/demo/alpha' })).toBe(listed);
    const known = { projectPath: '/demo/alpha', folder: '-demo-alpha', sessions: [] };
    app.cachedAllProjects = [known];
    expect(groups.overviewGroupFolder({ path: '/demo/alpha' })).toBe(known);
    expect(groups.overviewGroupFolder({ path: '/demo/zeta' })).toMatchObject({ projectPath: '/demo/zeta', sessions: [] });
  });
});

describe('the + of a group', () => {
  test('a folder opens its New session popover on the button', () => {
    const button = anchor();
    groups.overviewGroupNew(FOLDER.group, button);
    expect(mocks.showNewSessionPopover).toHaveBeenCalledWith(expect.objectContaining({ projectPath: '/demo/alpha' }), button);
  });

  test('a project opens its New session menu', () => {
    const project = { id: 'p1', name: 'Alpha' };
    const menu = [{ label: 'Claude in Alpha' }];
    mocks.helpers.findTreeProject.mockReturnValue(project);
    mocks.newSessionItems.mockReturnValue(menu);
    const button = anchor();
    groups.overviewGroupNew({ kind: 'project', projectId: 'p1' }, button);
    expect(mocks.newSessionItems).toHaveBeenCalledWith(project, null);
    expect(mocks.showContextMenu).toHaveBeenCalledWith(menu, { anchor: button });
  });

  test('a project that is gone, a group with no buttons and no group open nothing', () => {
    groups.overviewGroupNew({ kind: 'project', projectId: 'gone' }, anchor());
    groups.overviewGroupNew({ kind: 'cli' }, anchor());
    groups.overviewGroupNew(undefined, anchor());
    expect(mocks.showContextMenu).not.toHaveBeenCalled();
    expect(mocks.showNewSessionPopover).not.toHaveBeenCalled();
  });
});

describe('the menu of a group', () => {
  test("a project group is the project's own right-click menu, and none when the project is gone", () => {
    const menu = [{ label: 'Rename' }];
    mocks.helpers.findTreeProject.mockReturnValueOnce({ id: 'p1' });
    mocks.projectMenuItems.mockReturnValue(menu);
    expect(items({ kind: 'project', projectId: 'p1' })).toBe(menu);
    expect(items({ kind: 'project', projectId: 'gone' })).toEqual([]);
    expect(items({ kind: 'cli' })).toEqual([]);
    expect(items(undefined)).toEqual([]);
  });

  test("a folder's lists its new session, tasks, schedule, settings and archive items", () => {
    const list = items(FOLDER.group);
    expect(list.map((item) => item.label ?? '-')).toEqual(['New session…', 'Set up project tasks', 'New scheduled task…', 'Folder settings', '-', 'Archive all sessions…']);
    expect(itemOf(list, 'Set up project tasks').hint).toBe('');
  });

  test('its items do what they say', () => {
    const at = anchor();
    const folder = { projectPath: '/demo/alpha', hasTaskFile: true };
    mocks.findProject.mockReturnValue(folder);
    mocks.runningTaskCount.mockReturnValue(2);
    const openSettingsViewer = vi.fn();
    mocks.settingsMain.mockReturnValue({ openSettingsViewer });
    const list = items(FOLDER.group, at);
    itemOf(list, 'New session…').onClick?.();
    expect(mocks.showNewSessionPopover).toHaveBeenCalledWith(folder, at);
    const task = itemOf(list, 'Run project task');
    expect(task.hint).toBe('2 running');
    task.onClick?.();
    expect(mocks.showTaskPopover).toHaveBeenCalledWith(folder, at);
    itemOf(list, 'New scheduled task…').onClick?.();
    expect(mocks.showScheduleDialog).toHaveBeenCalledWith({ cwd: '/demo/alpha' });
    itemOf(list, 'Folder settings').onClick?.();
    expect(openSettingsViewer).toHaveBeenCalledWith('project', '/demo/alpha');
    itemOf(list, 'Archive all sessions…').onClick?.();
    expect(mocks.archiveFolderSessions).toHaveBeenCalledWith('/demo/alpha');
  });

  test('a folder whose task file failed to read still offers to run its tasks; settings need the Settings page', () => {
    mocks.findProject.mockReturnValue({ projectPath: '/demo/alpha', taskError: 'bad json' });
    const list = items(FOLDER.group);
    expect(list.some((item) => item.label === 'Run project task')).toBe(true);
    expect(() => itemOf(list, 'Folder settings').onClick?.()).not.toThrow();
  });

  test('a folder with scheduled tasks lists them in a submenu', () => {
    const schedules = [{ id: 's1' }, { id: 's2' }];
    const submenu = [{ label: 'Nightly' }];
    mocks.schedulesForFolder.mockReturnValue(schedules);
    mocks.scheduleMenuItems.mockReturnValue(submenu);
    const scheduled = itemOf(items(FOLDER.group), 'Scheduled tasks');
    expect(scheduled.hint).toBe('2');
    expect(scheduled.submenu).toBe(submenu);
    expect(mocks.scheduleMenuItems).toHaveBeenCalledWith(schedules, { cwd: '/demo/alpha' });
  });

  test('a worktree can be hidden', () => {
    const list = items({ kind: 'folder', path: WORKTREE });
    expect(list.at(-1)?.label).toBe('Hide worktree');
    list.at(-1)?.onClick?.();
    expect(mocks.hideWorktree).toHaveBeenCalledWith(WORKTREE);
  });
});

/** A group header as overview.ts leaves it: the name span the repository button follows. */
function header(): HTMLElement {
  const element = document.createElement('div');
  element.innerHTML = '<span class="ov-group-name">alpha</span>';
  document.body.appendChild(element);
  return element;
}

describe('the header', () => {
  test('gets the buttons once, and shows them for the groups that have them', () => {
    const element = header();
    groups.decorateOverviewGroupHeader(element, FOLDER.group);
    const actions = element.querySelector<HTMLElement>('.ov-group-actions');
    expect(actions?.querySelectorAll('button')).toHaveLength(2);
    expect(actions?.hidden).toBe(false);
    expect(groups.ovGroupOfHeader.get(element)).toBe(FOLDER.group);
    groups.decorateOverviewGroupHeader(element, { kind: 'cli', key: 'claude' });
    expect(element.querySelectorAll('.ov-group-actions')).toHaveLength(1);
    expect(element.querySelector<HTMLElement>('.ov-group-actions')?.hidden).toBe(true);
  });

  test('the + and ⋯ act for the group the header was drawn for last', () => {
    const element = header();
    groups.decorateOverviewGroupHeader(element, FOLDER.group);
    groups.decorateOverviewGroupHeader(element, { kind: 'folder', path: '/demo/beta' });
    const plus = queryOf(element, '.ov-group-new', HTMLButtonElement);
    plus.click();
    expect(mocks.showNewSessionPopover).toHaveBeenCalledWith(expect.objectContaining({ projectPath: '/demo/beta' }), plus);
    const more = queryOf(element, '.ov-group-more', HTMLButtonElement);
    more.click();
    expect(mocks.showContextMenu).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ label: 'Folder settings' })]), { anchor: more });
  });

  test("a right click opens the same menu where the pointer is, and a group with no menu keeps the browser's", () => {
    const element = header();
    groups.decorateOverviewGroupHeader(element, FOLDER.group);
    const click = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 34 });
    element.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(mocks.showContextMenu).toHaveBeenCalledWith(expect.any(Array), { x: 12, y: 34 });
    mocks.showContextMenu.mockClear();
    groups.decorateOverviewGroupHeader(element, { kind: 'cli', key: 'claude' });
    const plain = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    element.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
    expect(mocks.showContextMenu).not.toHaveBeenCalled();
  });

  test("a folder's header gets the button to its repository beside the name, the others none", () => {
    const place = vi.fn();
    mocks.repoWebLinks.mockReturnValue({ placeRepoWebLink: place });
    const element = header();
    groups.decorateOverviewGroupHeader(element, FOLDER.group);
    expect(place).toHaveBeenLastCalledWith(element.querySelector('.ov-group-name'), '/demo/alpha');
    groups.decorateOverviewGroupHeader(element, { kind: 'cli', key: 'claude' });
    expect(place).toHaveBeenLastCalledWith(element.querySelector('.ov-group-name'), '');
  });
});
