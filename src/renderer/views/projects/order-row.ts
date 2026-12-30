// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Order by dragging for the list's React rows (the Starred section, a drawer's Pinned group): the
// same handlers as bindOrderDrag (order-drag.ts), as props, and the row's marks (is-dragging,
// drop-before, drop-after) as state the row renders, so a later render keeps them. The drag in progress is kept here,
// below both.
import { useSyncExternalStore } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';
import { present } from '../../../common/present';
import { dropIndex, moveId } from '../../../../shared/src/pinned-order';
import { nodeOf } from '../../ui/event-target';
import { queryAllInPage } from '../sidebar/owner-document';

interface RowKey {
  group: string;
  id: string;
}

/** The row being dragged, so only the rows of its own group take it. */
interface OrderDrag {
  group: string;
  id: string;
}

let orderDrag: OrderDrag | null = null;
export const ORDER_DRAG_TYPE = 'application/x-axiboard-order';

/** The row being dragged (one of the list's React rows or a row bound here), shared by both. */
export function currentOrderDrag(): OrderDrag | null {
  return orderDrag;
}
export function setCurrentOrderDrag(drag: OrderDrag | null): void {
  orderDrag = drag;
}

let dragging: RowKey | null = null;
let mark: (RowKey & { after: boolean }) | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) listener();
}
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
/** `a` when it is that row's, else null. */
const same = <K extends RowKey>(a: K | null, group: string, id: string): K | null => (a && a.group === group && a.id === id ? a : null);

/** Takes the drop marks off every row but `except` (an element of a marked row). */
export function clearOrderRowMarks(except?: Element | null): void {
  if (!mark) return;
  const keep = except instanceof Element && except.getAttribute('data-order-group') === mark.group && except.getAttribute('data-order-id') === mark.id;
  if (keep) return;
  mark = null;
  emit();
}

export function clearOrderDropMarks(except?: Element | null): void {
  clearOrderRowMarks(except);
  queryAllInPage('[data-order-group].drop-before, [data-order-group].drop-after').forEach((el) => {
    if (el !== except) el.classList.remove('drop-before', 'drop-after');
  });
}

/**
 * Takes the marks off the rows of the groups `redrawn` accepts: the rows a render draws again lose
 * them, as the legacy list's did (the drag itself goes on).
 */
export function resetOrderRowMarks(redrawn: (group: string) => boolean): void {
  let changed = false;
  if (dragging && redrawn(dragging.group)) {
    dragging = null;
    changed = true;
  }
  if (mark && redrawn(mark.group)) {
    mark = null;
    changed = true;
  }
  if (changed) emit();
}

/** The classes a row of `group` shows for the drag in progress. */
function marksOf(group: string, id: string): string {
  const classes: string[] = [];
  if (same(dragging, group, id)) classes.push('is-dragging');
  const marked = same(mark, group, id);
  if (marked) classes.push(marked.after ? 'drop-after' : 'drop-before');
  return classes.join(' ');
}

/** The drag in progress when it is of `group`, else null. */
export function dragOf(group: string | undefined) {
  const drag = currentOrderDrag();
  return drag && drag.group === group ? drag : null;
}

export interface OrderRow {
  /** Classes to add to the row's own. */
  marks: string;
  /** The attributes and handlers of a row dragged among its group's (none for a row outside one). */
  props: Record<string, unknown>;
}

/** Whether the pointer is over the lower half of the row. */
function lowerHalf(e: ReactDragEvent<HTMLElement>): boolean {
  const rect = e.currentTarget.getBoundingClientRect();
  return e.clientY > rect.top + rect.height / 2;
}

/** The row dragged goes before or after this one, by the half it is dropped on. */
function dropOnRow(e: ReactDragEvent<HTMLElement>, { group, id }: RowKey, onOrder: (ids: string[], group: string) => unknown): void {
  const drag = dragOf(group);
  if (!drag) return;
  e.preventDefault();
  e.stopPropagation();
  const { group: from, id: fromId } = drag;
  const after = lowerHalf(e);
  clearOrderDropMarks();
  const ids = [...queryAllInPage<HTMLElement>('[data-order-group]')].filter((el) => el.dataset.orderGroup === from).map((el) => present(el.dataset.orderId, 'order id'));
  const index = dropIndex(ids, fromId, id, after);
  if (index !== null) onOrder(moveId(ids, fromId, index), from);
}

/** The attributes and drag handlers of the row `id` of `group`. */
function orderRowProps(group: string, id: string, onOrder: (ids: string[], group: string) => unknown): Record<string, unknown> {
  return {
    'data-order-group': group,
    'data-order-id': id,
    draggable: 'true',
    onDragStart(e: ReactDragEvent<HTMLElement>) {
      setCurrentOrderDrag({ group, id });
      e.dataTransfer.setData(ORDER_DRAG_TYPE, id);
      e.dataTransfer.effectAllowed = 'move';
      dragging = { group, id };
      emit();
    },
    onDragEnd() {
      setCurrentOrderDrag(null);
      if (same(dragging, group, id)) {
        dragging = null;
        emit();
      }
      clearOrderDropMarks();
    },
    onDragOver(e: ReactDragEvent<HTMLElement>) {
      if (!dragOf(group)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      clearOrderDropMarks(e.currentTarget);
      const after = lowerHalf(e);
      if (same(mark, group, id)?.after !== after) {
        mark = { group, id, after };
        emit();
      }
    },
    onDragLeave(e: ReactDragEvent<HTMLElement>) {
      if (e.currentTarget.contains(nodeOf(e.relatedTarget))) return;
      if (same(mark, group, id)) {
        mark = null;
        emit();
      }
    },
    onDrop(e: ReactDragEvent<HTMLElement>) {
      dropOnRow(e, { group, id }, onOrder);
    },
  };
}

/**
 * A row of `group` (null: not ordered) dragged among the rows of its group by its `id`. `onOrder`
 * gets the group's ids in their new order, read from the rows on screen.
 */
export function useOrderRow(group: string | null, id: string, onOrder: (ids: string[], group: string) => unknown): OrderRow {
  const marks = useSyncExternalStore(subscribe, () => (group ? marksOf(group, id) : ''));
  if (!group) return { marks: '', props: {} };
  return { marks, props: orderRowProps(group, id, onOrder) };
}
