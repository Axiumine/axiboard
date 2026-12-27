// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// plan-actions.ts: the changes the Plan and Todos tabs make (apply and reload, delete and undo, move) and the two menus that offer them.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return { own: spyBag('reloadPlanAndRender') };
});
const mocks = vi.hoisted(() => ({ alert: vi.fn(), changePlan: vi.fn(), showContextMenu: vi.fn<(items: MenuItem[], at: { anchor: Element }) => void>() }));

vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: mocks.alert }));
vi.mock('./shell-page', () => ({ call: { showContextMenu: mocks.showContextMenu } }));
vi.mock('./tabs-calls', () => ({ own: bags.own }));
vi.mock('./plan-model', async (original) => ({ ...(await original<object>()), changePlan: mocks.changePlan }));

import type { MenuItem } from '../../ui/context-menu';
import { applyAndReload, deleteEntry, moveOp, showEntryMenu, showPlanMenu, undoDelete } from './plan-actions';
import type { PlanTabState } from './plan-model';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const { own } = bags;
const call = { showContextMenu: mocks.showContextMenu };
const project = partly<ShellProject>({ id: 'p1' });
const api = { exportPlanFiles: vi.fn(), openPlanBackup: vi.fn() };
let state: PlanTabState;

const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, {}];
const menu = (): MenuItem[] => must(call.showContextMenu.mock.calls.at(-1))[0];
const item = (label: string): MenuItem =>
  must(
    menu().find((entry) => entry.label === label),
    label,
  );
const click = (label: string): unknown => must(item(label).onClick)();
const flush = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

beforeEach(() => {
  vi.resetAllMocks();
  window.api = partly<typeof window.api>(api);
  state = { data: null, error: null, expanded: new Set(), showDone: false };
  mocks.changePlan.mockResolvedValue(null);
  own.reloadPlanAndRender.mockResolvedValue(undefined);
});

describe('applyAndReload', () => {
  test('makes the changes, reads the plan again and says so', async () => {
    const ops = [{ op: 'archive' as const, id: 'a' }];
    expect(await applyAndReload(project, state, ops)).toBe(true);
    expect(mocks.changePlan).toHaveBeenCalledWith(project, ops);
    expect(own.reloadPlanAndRender).toHaveBeenCalledWith(project, state);
  });

  test('tells the user why a change was refused, and does not reload', async () => {
    mocks.changePlan.mockResolvedValue('stale id');
    expect(await applyAndReload(project, state, [])).toBe(false);
    expect(mocks.alert).toHaveBeenCalledWith('stale id');
    expect(own.reloadPlanAndRender).not.toHaveBeenCalled();
  });
});

describe('deleteEntry and undoDelete', () => {
  test('a deleted entry is kept for Undo, with the tab it was on', async () => {
    await deleteEntry(project, state, { id: 'a', text: 'first', tab: 'plan' });
    expect(mocks.changePlan).toHaveBeenCalledWith(project, [{ op: 'delete', id: 'a' }]);
    expect(state.undo).toEqual({ id: 'a', text: 'first', tab: 'plan' });
    expect(own.reloadPlanAndRender).toHaveBeenCalledWith(project, state);
  });

  test('a refused deletion is reported and nothing is kept', async () => {
    mocks.changePlan.mockResolvedValue('gone');
    await deleteEntry(project, state, { id: 'a', text: 'first', tab: 'plan' });
    expect(mocks.alert).toHaveBeenCalledWith('gone');
    expect(state.undo).toBeUndefined();
    expect(own.reloadPlanAndRender).not.toHaveBeenCalled();
  });

  test('Undo brings back the last deletion once', async () => {
    state.undo = { id: 'a', text: 'first', tab: 'plan' };
    await undoDelete(project, state);
    expect(mocks.changePlan).toHaveBeenCalledWith(project, [{ op: 'restore', id: 'a' }]);
    expect(state.undo).toBeNull();
    await undoDelete(project, state);
    expect(mocks.changePlan).toHaveBeenCalledTimes(1);
  });
});

describe('moveOp', () => {
  test('moving up puts the entry after the one two places before it, or first', () => {
    expect(moveOp(list, 2, -1)).toEqual({ op: 'move', id: 'c', after: 'a' });
    expect(moveOp(list, 1, -1)).toEqual({ op: 'move', id: 'b', after: null });
    expect(moveOp(list, 0, -1)).toBeNull();
    expect(moveOp([{}, { id: 'b' }, { id: 'c' }], 2, -1)).toEqual({ op: 'move', id: 'c', after: null });
  });

  test('moving down puts the entry after the next one', () => {
    expect(moveOp(list, 0, 1)).toEqual({ op: 'move', id: 'a', after: 'b' });
    expect(moveOp(list, 2, 1)).toBeNull();
  });

  test('an entry with no id, or past the list, cannot move', () => {
    expect(moveOp(list, 3, 1)).toBeNull();
    expect(moveOp(list, 9, -1)).toBeNull();
  });
});

describe('showEntryMenu', () => {
  const anchor = document.createElement('button');
  const open = (index: number, extra: Partial<Parameters<typeof showEntryMenu>[0]> = {}): { onEdit: () => void } => {
    const onEdit = vi.fn();
    showEntryMenu({ project, state, list, index, text: 'first', tab: 'plan', onEdit, anchor, ...extra });
    return { onEdit };
  };

  test('an entry with no id has no menu', () => {
    open(3);
    expect(call.showContextMenu).not.toHaveBeenCalled();
  });

  test('offers Edit, the moves that are possible and Delete, under the anchor', async () => {
    const { onEdit } = open(1);
    expect(must(call.showContextMenu.mock.calls[0])[1]).toEqual({ anchor });
    expect(menu().map((entry) => entry.label ?? '-')).toEqual(['Edit', 'Move up', 'Move down', '-', 'Delete']);
    click('Edit');
    expect(onEdit).toHaveBeenCalledTimes(1);
    click('Move up');
    await flush();
    expect(mocks.changePlan).toHaveBeenLastCalledWith(project, [{ op: 'move', id: 'b', after: null }]);
    click('Move down');
    await flush();
    expect(mocks.changePlan).toHaveBeenLastCalledWith(project, [{ op: 'move', id: 'b', after: 'c' }]);
    click('Delete');
    await flush();
    expect(mocks.changePlan).toHaveBeenLastCalledWith(project, [{ op: 'delete', id: 'b' }]);
    expect(state.undo).toEqual({ id: 'b', text: 'first', tab: 'plan' });
  });

  test('a move that is not possible is disabled and does nothing', async () => {
    open(0);
    expect(item('Move up').disabled).toBe(true);
    click('Move up');
    open(2);
    expect(item('Move down').disabled).toBe(true);
    click('Move down');
    await flush();
    expect(mocks.changePlan).not.toHaveBeenCalled();
  });

  test('rows above Edit, other labels and no moves for an entry that has no place', () => {
    open(1, { first: [{ label: 'Add an item' }], editLabel: 'Rename', deleteLabel: 'Remove', moves: false });
    expect(menu().map((entry) => entry.label ?? '-')).toEqual(['Add an item', 'Rename', '-', 'Remove']);
  });
});

describe('showPlanMenu', () => {
  const anchor = document.createElement('button');
  const open = (): { redraw: () => void } => {
    const redraw = vi.fn();
    showPlanMenu(project, state, anchor, redraw);
    return { redraw };
  };

  test('offers the export and the backup folder under the anchor', () => {
    open();
    expect(must(call.showContextMenu.mock.calls[0])[1]).toEqual({ anchor });
    expect(menu().map((entry) => entry.label)).toEqual(['Export as Markdown', 'Open the backup folder']);
    expect(item('Export as Markdown').disabled).toBe(false);
    state.data = { trackerPath: '', planPath: '', todosPath: '', store: 'files' };
    open();
    expect(item('Export as Markdown').disabled).toBe(true);
  });

  test('an export that worked leaves a note in the tab and draws it', async () => {
    const { redraw } = open();
    api.exportPlanFiles.mockResolvedValue({ ok: true, dir: '/backup' });
    await click('Export as Markdown');
    expect(api.exportPlanFiles).toHaveBeenCalledWith('p1');
    expect(state.notice).toBe('The plan was written as Markdown to /backup.');
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  test('an export that failed says why, with the message of the answer, of a throw, or none', async () => {
    const { redraw } = open();
    api.exportPlanFiles.mockResolvedValue({ ok: false, error: 'disk full' });
    await click('Export as Markdown');
    expect(mocks.alert).toHaveBeenLastCalledWith('disk full');
    api.exportPlanFiles.mockRejectedValue(new Error('offline'));
    await click('Export as Markdown');
    expect(mocks.alert).toHaveBeenLastCalledWith('offline');
    api.exportPlanFiles.mockResolvedValue(null);
    await click('Export as Markdown');
    expect(mocks.alert).toHaveBeenLastCalledWith('Could not export the plan');
    expect(redraw).not.toHaveBeenCalled();
    expect(state.notice).toBeUndefined();
  });

  test('the backup folder opens, or the user is told why not', async () => {
    open();
    api.openPlanBackup.mockResolvedValue({ ok: true });
    await click('Open the backup folder');
    expect(api.openPlanBackup).toHaveBeenCalledWith('p1');
    expect(mocks.alert).not.toHaveBeenCalled();
    api.openPlanBackup.mockResolvedValue({ ok: false, error: 'no folder' });
    await click('Open the backup folder');
    expect(mocks.alert).toHaveBeenLastCalledWith('no folder');
    api.openPlanBackup.mockRejectedValue(new Error('offline'));
    await click('Open the backup folder');
    expect(mocks.alert).toHaveBeenLastCalledWith('offline');
    api.openPlanBackup.mockResolvedValue(undefined);
    await click('Open the backup folder');
    expect(mocks.alert).toHaveBeenLastCalledWith('Could not open the backup folder');
  });
});
