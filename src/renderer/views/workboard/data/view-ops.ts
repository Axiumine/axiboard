// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changes of a view: its filter, sorts, group, and the properties it shows. One of a table of the user is kept; of a
// source, which keeps nothing, it holds while the table is open.
import type { Property, View } from '../../../../../shared/src/workboard/data/model';
import type { TableOp } from '../../../../../shared/src/workboard/data/ops';
import { columnsOf } from '../../../../../shared/src/workboard/data/schema';

export const viewOp = (view: View, change: Partial<View>): TableOp => ({ op: 'put_view', view: { ...view, ...change } });

export function hiddenToggled(view: View, id: string): Partial<View> {
  const hidden = view.hidden ?? [];
  return { hidden: hidden.includes(id) ? hidden.filter((one) => one !== id) : [...hidden, id] };
}

/** The columns with one moved before another, or by a step. */
export function movedColumn(properties: readonly Property[], view: View, id: string, to: number): Partial<View> {
  const ids = columnsOf(properties, view).map((property) => property.id);
  const rest = ids.filter((one) => one !== id);
  const at = Math.max(1, Math.min(to, rest.length));
  return { columns: [...rest.slice(0, at), id, ...rest.slice(at)] };
}

const WIDTHS: Readonly<Record<string, number>> = { title: 280, text: 220, url: 220, date: 150, number: 110, checkbox: 90 };

export const widthOf = (view: View, property: Property): number => view.widths?.[property.id] ?? WIDTHS[property.type] ?? 150;
