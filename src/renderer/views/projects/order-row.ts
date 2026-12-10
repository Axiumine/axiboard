// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Order by dragging for the list's React rows (the Starred section, a drawer's Pinned group): the
// same handlers as bindOrderDrag (order-drag.ts), as props, and the row's marks (is-dragging,
// drop-before, drop-after) as state the row renders, so a later render keeps them.
import { useSyncExternalStore } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';
import { dropIndex, moveId } from '../../../../shared/src/pinned-order';
import { ORDER_DRAG_TYPE, clearOrderDropMarks, currentOrderDrag, setCurrentOrderDrag } from './order-drag';
import { queryAllInPage } from '../sidebar/owner-document';

interface RowKey { group: string; id: string }

let dragging: RowKey | null = null;
let mark: (RowKey & { after: boolean }) | null = null;
const listeners = new Set<() => void>();

function emit(): void { for (const listener of [...listeners]) listener(); }
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const same = (a: RowKey | null, group: string, id: string): boolean => !!a && a.group === group && a.id === id;

/** Takes the drop marks off every row but `except` (an element of a marked row). */
export function clearOrderRowMarks(except?: Element | null): void {
  if (!mark) return;
  const keep = except instanceof Element && (except as HTMLElement).dataset?.orderGroup === mark.group && (except as HTMLElement).dataset?.orderId === mark.id;
  if (keep) return;
  mark = null;
  emit();
}

/**
 * Takes the marks off the rows of the groups `redrawn` accepts: the rows a render draws again lose
 * them, as the legacy list's did (the drag itself goes on).
 */
export function resetOrderRowMarks(redrawn: (group: string) => boolean): void {
  let changed = false;
  if (dragging && redrawn(dragging.group)) { dragging = null; changed = true; }
  if (mark && redrawn(mark.group)) { mark = null; changed = true; }
  if (changed) emit();
}

/** The classes a row of `group` shows for the drag in progress. */
function marksOf(group: string, id: string): string {
  const classes: string[] = [];
  if (same(dragging, group, id)) classes.push('is-dragging');
  if (same(mark, group, id)) classes.push(mark!.after ? 'drop-after' : 'drop-before');
  return classes.join(' ');
}

export interface OrderRow {
  /** Classes to add to the row's own. */
  marks: string;
  /** The attributes and handlers of a row dragged among its group's (none for a row outside one). */
  props: Record<string, unknown>;
}

/**
 * A row of `group` (null: not ordered) dragged among the rows of its group by its `id`. `onOrder`
 * gets the group's ids in their new order, read from the rows on screen.
 */
export function useOrderRow(group: string | null, id: string, onOrder: (ids: string[], group: string) => unknown): OrderRow {
  const marks = useSyncExternalStore(subscribe, () => (group ? marksOf(group, id) : ''));
  if (!group) return { marks: '', props: {} };
  const lowerHalf = (e: ReactDragEvent<HTMLElement>): boolean => {
    const rect = e.currentTarget.getBoundingClientRect();
    return e.clientY > rect.top + rect.height / 2;
  };
  const accepts = (): boolean => { const drag = currentOrderDrag(); return !!drag && drag.group === group; };
  return {
    marks,
    props: {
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
        if (same(dragging, group, id)) { dragging = null; emit(); }
        clearOrderDropMarks();
      },
      onDragOver(e: ReactDragEvent<HTMLElement>) {
        if (!accepts()) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        clearOrderDropMarks(e.currentTarget);
        const after = lowerHalf(e);
        if (!same(mark, group, id) || mark!.after !== after) { mark = { group, id, after }; emit(); }
      },
      onDragLeave(e: ReactDragEvent<HTMLElement>) {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        if (same(mark, group, id)) { mark = null; emit(); }
      },
      onDrop(e: ReactDragEvent<HTMLElement>) {
        if (!accepts()) return;
        e.preventDefault();
        e.stopPropagation();
        const { group: from, id: fromId } = currentOrderDrag()!;
        const after = lowerHalf(e);
        clearOrderDropMarks();
        const ids = [...queryAllInPage<HTMLElement>('[data-order-group]')]
          .filter(el => el.dataset.orderGroup === from)
          .map(el => el.dataset.orderId as string);
        const index = dropIndex(ids, fromId, id, after);
        if (index !== null) onOrder(moveId(ids, fromId, index), from);
      },
    },
  };
}
