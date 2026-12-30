// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Order by dragging (order-drag.ts): the handlers bindOrderDrag puts on a row, and the two functions that keep a
// new order (the Starred section, a drawer's Pinned group).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: vi.fn() }));

import { alertOnTarget } from '../../ui/overlay-target';
import { setListEnv, setStandIns } from './list-env';
import type { ListEnv } from './list-env';
import { bindOrderDrag, markOrderRow, setPinnedOrder, setStarredOrder, treeCopiesOf } from './order-drag';
import { ORDER_DRAG_TYPE, clearOrderDropMarks, currentOrderDrag, setCurrentOrderDrag } from './order-row';
import type { PProject } from './types';
import { partly, unchecked } from '../../../../testing/stand-in';
import { wireProjects } from '../../app/wire/projects';
import { wireShell } from '../../app/wire/shell';

wireProjects();
wireShell();

/** A drag event the handlers read: its data transfer, where the pointer is, where it came from. */
function dragEvent(type: string, options: { clientY?: number; related?: Element | null } = {}): { event: Event; transfer: { setData: ReturnType<typeof vi.fn>; effectAllowed: string; dropEffect: string } } {
  const transfer = { setData: vi.fn(), effectAllowed: '', dropEffect: '' };
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: transfer });
  Object.defineProperty(event, 'clientY', { value: options.clientY ?? 0 });
  Object.defineProperty(event, 'relatedTarget', { value: options.related ?? null });
  return { event, transfer };
}

/** Three rows of one group, marked and bound, 20 px high each: the middle of the first is at y = 10. */
function makeRows(onOrder: (ids: string[], group: string) => unknown, group = 'starred'): [HTMLElement, HTMLElement, HTMLElement] {
  const make = (id: string): HTMLElement => {
    const row = document.createElement('div');
    row.getBoundingClientRect = () => partly<DOMRect>({ top: 0, height: 20 });
    markOrderRow(row, group, id);
    bindOrderDrag(row, onOrder);
    document.body.append(row);
    return row;
  };
  return [make('a'), make('b'), make('c')];
}

beforeEach(() => {
  document.body.innerHTML = '';
  setCurrentOrderDrag(null);
});

afterEach(() => {
  setStandIns(null);
  vi.clearAllMocks();
});

describe('markOrderRow and bindOrderDrag', () => {
  test('a marked row carries its group and id and can be dragged', () => {
    const [row] = makeRows(vi.fn());
    expect(row.dataset.orderGroup).toBe('starred');
    expect(row.dataset.orderId).toBe('a');
    expect(row.getAttribute('draggable')).toBe('true');
  });

  test('a row that is no longer marked loses its handlers', () => {
    const [row] = makeRows(vi.fn());
    delete row.dataset.orderGroup;
    bindOrderDrag(row, vi.fn());
    expect(row.ondragstart).toBeNull();
    expect(row.ondragend).toBeNull();
    expect(row.ondragover).toBeNull();
    expect(row.ondragleave).toBeNull();
    expect(row.ondrop).toBeNull();
  });

  test('dragstart remembers the row and dragend forgets it and clears the marks', () => {
    const [a, b] = makeRows(vi.fn());
    const start = dragEvent('dragstart');
    a.dispatchEvent(start.event);
    expect(currentOrderDrag()).toEqual({ group: 'starred', id: 'a' });
    expect(start.transfer.setData).toHaveBeenCalledWith(ORDER_DRAG_TYPE, 'a');
    expect(start.transfer.effectAllowed).toBe('move');
    expect(a.classList.contains('is-dragging')).toBe(true);
    b.classList.add('drop-before');

    a.dispatchEvent(dragEvent('dragend').event);
    expect(currentOrderDrag()).toBeNull();
    expect(a.classList.contains('is-dragging')).toBe(false);
    expect(b.classList.contains('drop-before')).toBe(false);
  });

  test('dragover marks the half the pointer is in, and only for a row of the dragged group', () => {
    const [a, b] = makeRows(vi.fn());
    const ignored = dragEvent('dragover');
    b.dispatchEvent(ignored.event);
    expect(ignored.event.defaultPrevented).toBe(false);

    a.dispatchEvent(dragEvent('dragstart').event);
    const upper = dragEvent('dragover', { clientY: 4 });
    b.dispatchEvent(upper.event);
    expect(upper.event.defaultPrevented).toBe(true);
    expect(upper.transfer.dropEffect).toBe('move');
    expect(b.classList.contains('drop-before')).toBe(true);
    expect(b.classList.contains('drop-after')).toBe(false);

    b.dispatchEvent(dragEvent('dragover', { clientY: 16 }).event);
    expect(b.classList.contains('drop-before')).toBe(false);
    expect(b.classList.contains('drop-after')).toBe(true);
  });

  test('a row of another group does not take the drag', () => {
    const [a] = makeRows(vi.fn());
    const other = document.createElement('div');
    markOrderRow(other, 'pinned:p1', 'x');
    bindOrderDrag(other, vi.fn());
    document.body.append(other);
    a.dispatchEvent(dragEvent('dragstart').event);
    const over = dragEvent('dragover');
    other.dispatchEvent(over.event);
    expect(over.event.defaultPrevented).toBe(false);
    const drop = dragEvent('drop');
    other.dispatchEvent(drop.event);
    expect(drop.event.defaultPrevented).toBe(false);
  });

  test('dragleave clears the marks only when the pointer leaves the row', () => {
    const [a, b] = makeRows(vi.fn());
    const child = document.createElement('span');
    b.append(child);
    a.dispatchEvent(dragEvent('dragstart').event);
    b.dispatchEvent(dragEvent('dragover', { clientY: 4 }).event);
    b.dispatchEvent(dragEvent('dragleave', { related: child }).event);
    expect(b.classList.contains('drop-before')).toBe(true);
    b.dispatchEvent(dragEvent('dragleave', { related: null }).event);
    expect(b.classList.contains('drop-before')).toBe(false);
  });

  test('a drop before or after a row gives the new order of the whole group', () => {
    const onOrder = vi.fn();
    const [a, , c] = makeRows(onOrder);
    a.dispatchEvent(dragEvent('dragstart').event);
    const after = dragEvent('drop', { clientY: 16 });
    c.dispatchEvent(after.event);
    expect(after.event.defaultPrevented).toBe(true);
    expect(onOrder).toHaveBeenLastCalledWith(['b', 'c', 'a'], 'starred');

    c.dispatchEvent(dragEvent('dragstart').event);
    a.dispatchEvent(dragEvent('drop', { clientY: 4 }).event);
    expect(onOrder).toHaveBeenLastCalledWith(['c', 'a', 'b'], 'starred');
  });

  test('a drop on the dragged row itself changes nothing', () => {
    const onOrder = vi.fn();
    const [a] = makeRows(onOrder);
    a.dispatchEvent(dragEvent('dragstart').event);
    a.dispatchEvent(dragEvent('drop', { clientY: 4 }).event);
    expect(onOrder).not.toHaveBeenCalled();
  });

  test('clearOrderDropMarks keeps the marks of the row it is told to except', () => {
    const [a, b] = makeRows(vi.fn());
    a.classList.add('drop-after');
    b.classList.add('drop-before');
    clearOrderDropMarks(a);
    expect(a.classList.contains('drop-after')).toBe(true);
    expect(b.classList.contains('drop-before')).toBe(false);
  });
});

describe('keeping a new order', () => {
  const project = (id: string, extra: Partial<PProject> = {}): PProject => partly<PProject>({ id, ...extra });
  let env: { cachedProjectTree: { projects?: PProject[] } | null; cachedProjectTreeAll: { projects?: PProject[] } | null; loadProjects: ReturnType<typeof vi.fn>; projectSessionsAll: ReturnType<typeof vi.fn> };
  let restore: ListEnv;
  let renderList: Mock;
  let refreshDrawer: Mock;

  beforeEach(() => {
    env = { cachedProjectTree: null, cachedProjectTreeAll: null, loadProjects: vi.fn(), projectSessionsAll: vi.fn(() => []) };
    restore = setListEnv(unchecked<ListEnv>(env));
    renderList = vi.fn();
    refreshDrawer = vi.fn();
    const stands: Record<string, Mock> = { renderProjectList: renderList, refreshProjectDrawer: refreshDrawer };
    setStandIns((name) => stands[name]);
    window.api = partly<typeof window.api>({ setStarredOrder: vi.fn(() => Promise.resolve(undefined)), setPinnedOrder: vi.fn(() => Promise.resolve(undefined)) });
  });

  afterEach(() => {
    setListEnv(restore);
  });

  test('treeCopiesOf finds the project in both trees and skips a tree that has none', () => {
    const inSidebar = project('p1');
    const inAll = project('p1');
    env.cachedProjectTree = { projects: [inSidebar, project('p2')] };
    env.cachedProjectTreeAll = { projects: [inAll] };
    expect(treeCopiesOf('p1')).toEqual([inSidebar, inAll]);
    env.cachedProjectTreeAll = {};
    expect(treeCopiesOf('p1')).toEqual([inSidebar]);
    env.cachedProjectTree = null;
    expect(treeCopiesOf('p1')).toEqual([]);
  });

  test('setStarredOrder ranks the projects at once, draws the list, then asks main', async () => {
    const p1 = project('p1');
    const p2 = project('p2');
    env.cachedProjectTree = { projects: [p1, p2] };
    await setStarredOrder(['p2', 'p1']);
    expect(p2.starRank).toBe(0);
    expect(p1.starRank).toBe(1);
    expect(renderList).toHaveBeenCalledTimes(1);
    expect(window.api.setStarredOrder).toHaveBeenCalledWith(['p2', 'p1']);
    expect(alertOnTarget).not.toHaveBeenCalled();
    expect(env.loadProjects).toHaveBeenCalledTimes(1);
  });

  test('setStarredOrder shows the error main answers with', async () => {
    vi.mocked(window.api.setStarredOrder).mockResolvedValue({ error: 'no way' });
    await setStarredOrder([]);
    expect(alertOnTarget).toHaveBeenCalledWith('no way');
  });

  test('setPinnedOrder ranks the pinned sessions of the project, refreshes its drawer, then asks main', async () => {
    const s1 = partly<{ sessionId: string; pinRank?: number }>({ sessionId: 's1' });
    const s2 = partly<{ sessionId: string; pinRank?: number }>({ sessionId: 's2' });
    const other = partly<{ sessionId: string; pinRank?: number }>({ sessionId: 's3' });
    env.cachedProjectTree = { projects: [project('p1')] };
    env.projectSessionsAll.mockReturnValue([s1, s2, other]);
    await setPinnedOrder(['s2', 's1'], 'pinned:p1');
    expect(s2.pinRank).toBe(0);
    expect(s1.pinRank).toBe(1);
    expect(other.pinRank).toBeUndefined();
    expect(refreshDrawer).toHaveBeenCalledWith('p1');
    expect(window.api.setPinnedOrder).toHaveBeenCalledWith(['s2', 's1']);
    expect(env.loadProjects).toHaveBeenCalledTimes(1);
  });

  test('setPinnedOrder shows the error main answers with', async () => {
    vi.mocked(window.api.setPinnedOrder).mockResolvedValue({ error: 'nope' });
    await setPinnedOrder([], 'pinned:p1');
    expect(alertOnTarget).toHaveBeenCalledWith('nope');
  });
});
