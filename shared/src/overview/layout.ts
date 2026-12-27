// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// layout.ts — the grid of an Overview: 12 columns, where widgets move up to fill the gaps and never overlap.
//
// A widget of an unknown id (one of a newer version) keeps its place like any other; it is only not drawn.
// Every function returns new items, in reading order, and leaves the ones it is given as they are.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { CATALOG, WIDGET_IDS } from './catalog';
import type { WidgetId } from './catalog';
import type { OverviewLayout, Placed } from './types';

const COLUMNS = 12;
/** How far down a saved widget can end: far more than anyone fills, and little enough for every app to draw. */
const MAX_ROWS = 1000;
const MAX_ITEMS = 200;
/** The smallest size of a widget the catalogue does not have. */
const UNKNOWN_MIN = { w: 3, h: 3 };

type LayoutCheck = { ok: true; layout: OverviewLayout } | { ok: false; error: string };

/** A layout may hold widgets that this version does not have. */
const isWidgetId = (id: string): id is WidgetId => (WIDGET_IDS as readonly string[]).includes(id);

/** Top to bottom, then left to right. */
const byPlace = (a: Placed, b: Placed): number => a.y - b.y || a.x - b.x;

/** Whether two widgets share a column. */
const sharesColumns = (a: { x: number; w: number }, b: { x: number; w: number }): boolean => a.x < b.x + b.w && b.x < a.x + a.w;

/** The smallest a widget can be. */
const minOf = (id: string): { w: number; h: number } => (isWidgetId(id) ? CATALOG[id].min : UNKNOWN_MIN);

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** Each widget, in the order given, goes right under the lowest one before it that shares a column with it. */
function stack(order: readonly Placed[]): Placed[] {
  const put: Placed[] = [];
  for (const item of order) {
    const y = put.reduce((low, other) => (sharesColumns(other, item) ? Math.max(low, other.y + other.h) : low), 0);
    put.push({ ...item, y });
  }
  // Sorting keeps the order of the widgets that share a column, so stacking the result again changes nothing.
  return put.sort(byPlace);
}

/** Whether `item` stays ahead of the widget that was moved to `moved` (from `from`). */
function staysAhead(item: Placed, moved: Placed, from: Placed | undefined): boolean {
  if (!sharesColumns(item, moved)) return item.y < moved.y;
  const middle = item.y + item.h / 2;
  // Moving down within its own columns, the widget passes another once its bottom is past the other's middle.
  if (from && moved.y > from.y && sharesColumns(item, from)) return moved.y + moved.h > middle;
  return moved.y >= middle;
}

/** The widget `moved` goes where it was put; the others make room for it and move back up. */
function settle(items: readonly Placed[], moved?: string, from?: Placed): Placed[] {
  const sorted = [...items].sort(byPlace);
  const target = sorted.find((item) => item.id === moved);
  if (!target) return stack(sorted);
  const others = sorted.filter((item) => item !== target);
  const ahead = new Set(others.filter((item) => staysAhead(item, target, from)));
  return stack([...others.filter((item) => ahead.has(item)), target, ...others.filter((item) => !ahead.has(item))]);
}

/** The highest, then leftmost, free place of that size. */
function firstFree(items: readonly Placed[], w: number, h: number): { x: number; y: number } {
  const isFree = (x: number, y: number): boolean => !items.some((item) => sharesColumns(item, { x, w }) && item.y < y + h && y < item.y + item.h);
  // A free place can always be moved up to the top or to the bottom of a widget, so only those rows are tried.
  const rows = [0, ...items.map((item) => item.y + item.h)].sort((a, b) => b - a);
  // Under all the others there is always one: from there up, and from the right to the left, the last found is the one.
  let place = { x: 0, y: Math.max(...rows) };
  for (const y of rows) {
    for (let x = COLUMNS - w; x >= 0; x--) if (isFree(x, y)) place = { x, y };
  }
  return place;
}

/** Adds a widget of the catalogue, at its size, in the first free place; nothing if it is there already. */
function addWidget(items: readonly Placed[], id: string): Placed[] {
  if (!isWidgetId(id) || items.some((item) => item.id === id)) return settle(items);
  const { w, h } = CATALOG[id].size;
  return settle([...items, { id, ...firstFree(items, w, h), w, h }]);
}

function removeWidget(items: readonly Placed[], id: string): Placed[] {
  return settle(items.filter((item) => item.id !== id));
}

/** The widgets this version has, up in the places the others leave free: only to be drawn, as a saved layout keeps them all. */
function knownWidgets(items: readonly Placed[]): readonly Placed[] {
  const known = items.filter(({ id }) => isWidgetId(id));
  return known.length === items.length ? items : settle(known);
}

/** Puts the widget `id` as `change` says and settles the others around it. */
function changeWidget(items: readonly Placed[], id: string, change: (item: Placed) => Placed): Placed[] {
  const from = items.find((item) => item.id === id);
  if (!from) return settle(items);
  const next = change(from);
  return settle(
    items.map((item) => (item === from ? next : item)),
    id,
    from,
  );
}

function moveWidget(items: readonly Placed[], id: string, x: number, y: number): Placed[] {
  return changeWidget(items, id, (item) => ({ ...item, x: clamp(x, 0, COLUMNS - item.w), y: Math.max(0, y) }));
}

/** Resizes a widget, not below its smallest size; one that would leave the grid on the right moves left. */
function resizeWidget(items: readonly Placed[], id: string, w: number, h: number): Placed[] {
  const min = minOf(id);
  return changeWidget(items, id, (item) => {
    const width = clamp(w, min.w, COLUMNS);
    return { ...item, x: Math.min(item.x, COLUMNS - width), w: width, h: Math.max(min.h, h) };
  });
}

/** Why a widget does not fit in the grid, or null. */
function whyOutside({ id, x, y, w, h }: Placed): string | null {
  if (x + w > COLUMNS) return `${id}: it goes past the ${COLUMNS} columns`;
  return y + h > MAX_ROWS ? `${id}: it goes past the ${MAX_ROWS} rows` : null;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isList = (value: unknown): value is unknown[] => Array.isArray(value);
/** Whether it is a whole number, `low` or more. */
const isWhole = (value: unknown, low: number): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= low;

/** One saved widget, or why it cannot be one. */
function checkItem(value: unknown): { item: Placed } | { error: string } {
  if (!isObject(value)) return { error: 'a widget is not an object' };
  const { id, x, y, w, h } = value;
  if (typeof id !== 'string' || id === '') return { error: 'a widget has no id' };
  if (!isWhole(x, 0) || !isWhole(y, 0) || !isWhole(w, 1) || !isWhole(h, 1)) return { error: `${id}: its place and size must be whole numbers` };
  const item = { id, x, y, w, h };
  const error = whyOutside(item);
  return error ? { error } : { item };
}

/** A layout read from outside (the database, a phone), checked and settled; unknown ids stay. */
function checkLayout(value: unknown): LayoutCheck {
  const fail = (error: string): LayoutCheck => ({ ok: false, error });
  if (!isObject(value)) return fail('the layout is not an object');
  const { version, items } = value;
  if (version !== 1) return fail('the layout is of an unknown version');
  if (!isList(items)) return fail('the layout has no list of widgets');
  if (items.length > MAX_ITEMS) return fail(`the layout has more than ${MAX_ITEMS} widgets`);
  const checked = new Map<string, Placed>();
  for (const entry of items) {
    const read = checkItem(entry);
    if ('error' in read) return fail(read.error);
    const { item } = read;
    if (checked.has(item.id)) return fail(`${item.id}: it is there twice`);
    checked.set(item.id, item);
  }
  // Widgets saved one over the other end up one under the other, lower than they were.
  const settled = settle([...checked.values()]);
  const error = settled.map(whyOutside).find((why) => why !== null);
  return error ? fail(error) : { ok: true, layout: { version: 1, items: settled } };
}

export type { LayoutCheck };
export { COLUMNS, MAX_ROWS, MAX_ITEMS, isWidgetId, minOf, knownWidgets, byPlace, stack, settle, addWidget, removeWidget, moveWidget, resizeWidget, checkLayout };
