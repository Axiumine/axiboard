// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// edit.ts — an Overview while it is composed: its widgets, the projects it is for, and the steps to undo and to redo.
//
// `items` are all the widgets of the saved layout, those of a newer version too: they are moved and removed like any other,
// and saved again. Every function returns new values and leaves the ones it is given as they are.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { OverviewLayoutDto, SavedLayout } from '../remote/dto-overview';
import { BEFORE_LAYOUT, CATALOG, DEFAULT_LAYOUT, EMPTY_LAYOUT } from './catalog';
import { COLUMNS, isWidgetId, MAX_ROWS, moveWidget, resizeWidget, settle } from './layout';
import { moveInOrder } from './phone-layout';
import type { OverviewLayout, Placed } from './types';

/** The projects a layout is saved for: those without their own, or only this one. */
type EditScope = 'all' | 'project';

type StartFrom = 'default' | 'before' | 'empty';

type Direction = 'left' | 'right' | 'up' | 'down';

type Items = readonly Placed[];

/** What a step is about: how it is announced, and its widget, to show where that is after it; null when it is of many. */
interface StepInfo {
  text: string;
  id: string | null;
}

/** `items` are those before the step, or after it for one to redo. */
interface Step extends StepInfo {
  items: Items;
}

/** Where a widget held by hand is let go: its place, or its size when it is held by its corner. */
type Drop = { x: number; y: number } | { w: number; h: number };

interface Edit {
  /** What was saved when the edit began, or when another layout was found in its place: a save starts from its revisions. */
  base: OverviewLayoutDto;
  scope: EditScope;
  items: Items;
  /** What the project shows without the edit. */
  start: Items;
  past: readonly Step[];
  /** The next one to redo at the end. */
  future: readonly Step[];
}

/** How many steps can be undone. */
const STEPS = 50;

const STARTS: Readonly<Record<StartFrom, OverviewLayout>> = { default: DEFAULT_LAYOUT, before: BEFORE_LAYOUT, empty: EMPTY_LAYOUT };

const isSamePlace = (a: Placed, b: Placed | undefined): boolean => a.id === b?.id && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** Whether two settled layouts are the same. */
const sameItems = (a: Items, b: Items): boolean => a.length === b.length && a.every((item, index) => isSamePlace(item, b[index]));

/** What stays inside the rows a layout can be saved with. */
const isInside = (items: Items): boolean => items.every(({ y, h }) => y + h <= MAX_ROWS);

/** An edit of what a project shows, for the projects that show it. */
function startEdit(base: OverviewLayoutDto): Edit {
  const items = settle(base.layout.items);
  return { base, scope: base.own ? 'project' : 'all', items, start: items, past: [], future: [] };
}

/** The items a composition to start from has. */
const itemsFrom = (from: StartFrom): Placed[] => settle(STARTS[from].items);

/** Goes to `items` with a step that can be undone; the same edit when nothing changes, or when it could not be saved. */
function step(edit: Edit, items: Items, info: StepInfo): Edit {
  if (sameItems(items, edit.items) || !isInside(items)) return edit;
  return { ...edit, items, past: [...edit.past, { ...info, items: edit.items }].slice(-STEPS), future: [] };
}

function undo(edit: Edit): Edit {
  const last = edit.past.at(-1);
  if (!last) return edit;
  return { ...edit, items: last.items, past: edit.past.slice(0, -1), future: [...edit.future, { ...last, items: edit.items }] };
}

function redo(edit: Edit): Edit {
  const next = edit.future.at(-1);
  if (!next) return edit;
  return { ...edit, items: next.items, past: [...edit.past, { ...next, items: edit.items }], future: edit.future.slice(0, -1) };
}

/** Whether leaving now would lose something: what is saved elsewhere meanwhile changes nothing of it. */
const isChanged = (edit: Edit): boolean => !sameItems(edit.items, edit.start);

/** The layout a save takes the place of; none while the project has no layout of its own. */
function savedAt(base: OverviewLayoutDto, scope: EditScope): SavedLayout | null {
  if (scope === 'all') return base.common;
  return base.own ? base : null;
}

/** Whether these are the widgets saved there, for the projects of `scope`. */
function holds(base: OverviewLayoutDto, scope: EditScope, items: Items): boolean {
  const saved = savedAt(base, scope);
  return saved !== null && !saved.unreadable && sameItems(settle(saved.layout.items), items);
}

/** Whether there is nothing to write: what was composed is what is saved, for the projects it is for. */
const isAsSaved = ({ base, scope, items }: Edit): boolean => base.own === (scope === 'project') && holds(base, scope, items);

/** Whether a save would replace a layout that is there and could not be read. */
const replacesUnreadable = ({ base, scope }: Edit): boolean => (scope === 'all' ? base.common.unreadable : base.unreadable) === true;

/** The same edit over what was found saved in the meantime. */
const rebased = (edit: Edit, found: OverviewLayoutDto): Edit => ({ ...edit, base: found });

/** Goes to what was found saved in the meantime: a step, so what was there comes back with an undo. */
function loadFound(edit: Edit, found: OverviewLayoutDto, info: StepInfo): Edit {
  const isCommon = edit.scope === 'all' && found.common.revision !== edit.base.common.revision;
  const items = settle((isCommon ? found.common : found).layout.items);
  return { ...step(rebased(edit, found), items, info), start: items };
}

/** Puts a widget of the catalogue where it is dropped; nothing if it is there already. */
function placeWidget(items: Items, id: string, x: number, y: number): Placed[] {
  if (!isWidgetId(id) || items.some((item) => item.id === id)) return settle(items);
  const { w, h } = CATALOG[id].size;
  return settle([...items, { id, x: Math.min(COLUMNS - w, Math.max(0, x)), y: Math.max(0, y), w, h }], id);
}

/** Resizes a widget from its corner: its left side stays where it is, so it is never wider than the columns there are from there. */
function stretchWidget(items: Items, id: string, w: number, h: number): Placed[] {
  const item = items.find((one) => one.id === id);
  return item ? resizeWidget(items, id, Math.min(w, COLUMNS - item.x), h) : settle(items);
}

/** The widgets with one let go there: what is shown while it is held, and what the step makes of it. */
function dropWidget(items: Items, id: string, to: Drop): Placed[] {
  if ('w' in to) return stretchWidget(items, id, to.w, to.h);
  return items.some((item) => item.id === id) ? moveWidget(items, id, to.x, to.y) : placeWidget(items, id, to.x, to.y);
}

const sharesColumns = (a: Placed, b: Placed): boolean => a.x < b.x + b.w && b.x < a.x + a.w;

/** The rows to try, the nearest first, for a widget to pass one of those over it or under it: just past their middle, as `settle` says. */
function rowsPast(items: Items, item: Placed, to: 'up' | 'down'): number[] {
  const others = items.filter((other) => other !== item && sharesColumns(other, item) && (to === 'up' ? other.y < item.y : other.y > item.y));
  if (to === 'up') return others.map(({ y, h }) => Math.ceil(y + h / 2) - 1).sort((a, b) => b - a);
  return others.map(({ y, h }) => Math.max(item.y + 1, Math.floor(y + h / 2 - item.h) + 1)).sort((a, b) => a - b);
}

/**
 * A step with an arrow: one column to a side, or past the widget over it or under it, as one row alone would change nothing
 * where every widget moves back up. The same items when there is nowhere to go.
 */
function nudgeWidget(items: Items, id: string, to: Direction): Items {
  const item = items.find((one) => one.id === id);
  if (!item) return items;
  if (to === 'left' || to === 'right') return moveWidget(items, id, item.x + (to === 'left' ? -1 : 1), item.y);
  for (const y of rowsPast(items, item, to)) {
    const next = moveWidget(items, id, item.x, y);
    if (!sameItems(next, items)) return next;
  }
  return items;
}

/**
 * Puts a widget at a place of the reading order, for a list of them; when the grid cannot hold that order, at the next one
 * on the same side that it can. The same items when there is nowhere to go.
 */
function orderWidget(items: Items, id: string, to: number): Items {
  const from = items.findIndex((item) => item.id === id);
  const by = Math.sign(to - from);
  if (from < 0 || by === 0) return items;
  for (let index = to; index >= 0 && index < items.length; index += by) {
    const next = moveInOrder(items, id, index);
    if (!sameItems(next, items)) return next;
  }
  return items;
}

/** The widget that comes after one in reading order, or the one before it at the end: where to go when that one is removed. */
function besides(items: Items, id: string): string | null {
  const at = items.findIndex((item) => item.id === id);
  if (at < 0) return null;
  const other = items.at(at + 1) ?? (at > 0 ? items.at(at - 1) : undefined);
  return other?.id ?? null;
}

export type { Direction, Drop, Edit, EditScope, Items, StartFrom, StepInfo };
export {
  startEdit, itemsFrom, step, undo, redo, isChanged, isAsSaved, holds, savedAt, replacesUnreadable, rebased, loadFound,
  stretchWidget, dropWidget, nudgeWidget, orderWidget, besides,
};
