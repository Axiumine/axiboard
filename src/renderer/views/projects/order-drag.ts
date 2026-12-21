// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Order by dragging: the Starred section of the project list, and each drawer's Pinned group
// (legacy projects-view.js, "Order by dragging"). A row marked with markOrderRow is dragged
// among the rows of its own group; the new order shows at once, then main keeps it.
import { nodeOf } from '../../ui/event-target';
import { present } from '../../../common/present';
import { dropIndex, moveId } from '../../../../shared/src/pinned-order';
import { refreshProjectDrawer } from './drawers-render';
import { renderProjectList } from './list-render';
import { E, standIn } from './list-env';
import { clearOrderRowMarks } from './order-row';
import type { PProject } from './types';
import { queryAllInPage } from '../sidebar/owner-document';
import { alertOnTarget } from '../../ui/overlay-target';

/** The row being dragged, so only the rows of its own group take it. */
interface OrderDrag {
  group: string;
  id: string;
}

let orderDrag: OrderDrag | null = null;
export const ORDER_DRAG_TYPE = 'application/x-axiboard-order';

/** The row being dragged (one of the list's React rows or a row bound here), shared by both. */
export function currentOrderDrag(): OrderDrag | null { return orderDrag; }
export function setCurrentOrderDrag(drag: OrderDrag | null): void { orderDrag = drag; }


/** Make a row one of `group`'s, dragged among them by its `id` (bindOrderDrag). */
export function markOrderRow(row: HTMLElement, group: string, id: string): void {
  row.dataset.orderGroup = group;
  row.dataset.orderId = id;
  row.setAttribute('draggable', 'true');
}

export function clearOrderDropMarks(except?: Element | null): void {
  clearOrderRowMarks(except);
  queryAllInPage('[data-order-group].drop-before, [data-order-group].drop-after').forEach((el) => {
    if (el !== except) el.classList.remove('drop-before', 'drop-after');
  });
}

/**
 * Let a marked row (markOrderRow) be dropped on the other rows of its group:
 * before one, or after it on its lower half. `onOrder` gets the group's ids in
 * their new order, read from the rows on screen. A row not marked loses the
 * handlers, as the old DOM-patching render kept a row that left the Starred section.
 */
export function bindOrderDrag(row: HTMLElement, onOrder: (ids: string[], group: string) => unknown): void {
  if (!row.dataset.orderGroup) {
    row.ondragstart = row.ondragend = row.ondragover = row.ondragleave = row.ondrop = null;
    return;
  }
  const lowerHalf = (e: DragEvent): boolean => {
    const rect = row.getBoundingClientRect();
    return e.clientY > rect.top + rect.height / 2;
  };
  /** The drag in progress when it is of this row's group, else null. */
  const accepted = (): OrderDrag | null => (orderDrag && orderDrag.group === row.dataset.orderGroup ? orderDrag : null);
  row.ondragstart = (e) => {
    orderDrag = { group: present(row.dataset.orderGroup, 'order group'), id: present(row.dataset.orderId, 'order id') };
    const transfer = present(e.dataTransfer, 'drag data');
    transfer.setData(ORDER_DRAG_TYPE, orderDrag.id);
    transfer.effectAllowed = 'move';
    row.classList.add('is-dragging');
  };
  row.ondragend = () => {
    orderDrag = null;
    row.classList.remove('is-dragging');
    clearOrderDropMarks();
  };
  row.ondragover = (e) => {
    if (!accepted()) return;
    e.preventDefault();
    present(e.dataTransfer, 'drag data').dropEffect = 'move';
    clearOrderDropMarks(row);
    const after = lowerHalf(e);
    row.classList.toggle('drop-after', after);
    row.classList.toggle('drop-before', !after);
  };
  row.ondragleave = (e) => {
    if (!row.contains(nodeOf(e.relatedTarget))) row.classList.remove('drop-before', 'drop-after');
  };
  row.ondrop = (e) => {
    const drag = accepted();
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    const { group, id: fromId } = drag;
    const after = lowerHalf(e);
    clearOrderDropMarks();
    const ids = [...queryAllInPage<HTMLElement>('[data-order-group]')]
      .filter(el => el.dataset.orderGroup === group)
      .map(el => present(el.dataset.orderId, 'order id'));
    const index = dropIndex(ids, fromId, present(row.dataset.orderId, 'order id'), after);
    if (index !== null) onOrder(moveId(ids, fromId, index), group);
  };
}

/** Both trees' copies of a project: the sidebar's and the one with the archived. */
export function treeCopiesOf(projectId: string): PProject[] {
  return [E.cachedProjectTree, E.cachedProjectTreeAll]
    .map(tree => (tree?.projects || []).find(p => p.id === projectId))
    .filter((p): p is PProject => !!p);
}

/** The Starred section in a new order: it shows at once, then main keeps it. */
export async function setStarredOrder(ids: string[]): Promise<void> {
  ids.forEach((id, rank) => { for (const project of treeCopiesOf(id)) project.starRank = rank; });
  standIn('renderProjectList', renderProjectList)();
  const result = await window.api.setStarredOrder(ids);
  if (result?.error) alertOnTarget(result.error);
  E.loadProjects();
}

/** A project's pinned sessions in a new order: its drawer shows it at once, then main keeps it. */
export async function setPinnedOrder(ids: string[], group: string): Promise<void> {
  const projectId = group.slice('pinned:'.length);
  const rankOf = new Map(ids.map((id, rank) => [id, rank]));
  for (const project of treeCopiesOf(projectId)) {
    for (const session of E.projectSessionsAll(project)) {
      const rank = rankOf.get(session.sessionId);
      if (rank !== undefined) session.pinRank = rank;
    }
  }
  standIn('refreshProjectDrawer', refreshProjectDrawer)(projectId);
  const result = await window.api.setPinnedOrder(ids);
  if (result?.error) alertOnTarget(result.error);
  E.loadProjects();
}
