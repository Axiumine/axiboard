// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The item spec and the placement math of the app's one menu style (the
// legacy menu builder of projects-view.js): shared by the imperative
// showContextMenu (context-menu.ts, what legacy calls) and the React
// <ContextMenu> (ContextMenu.tsx), so both draw and place a menu the same way.
import { PICONS } from './icons';

/** A second action at the right of a row (the Task Manager's "open in a window of its own"). */
export interface MenuSideAction {
  /** HTML of its icon. */
  icon?: string;
  title?: string;
  onClick?: () => void;
  /** Always in sight, dimmed, not only while the row is pointed at. */
  always?: boolean;
}

/** One row of a menu: a separator, a heading, or an item. Falsy entries are skipped. */
export interface MenuItem {
  sep?: boolean;
  head?: string;
  label?: string;
  /** HTML of the icon (an SVG string). */
  icon?: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  muted?: boolean;
  submenu?: MenuEntry[] | null;
  side?: MenuSideAction;
  /** null as none: a row that does nothing. */
  onClick?: (() => unknown) | null;
}

export type MenuEntry = MenuItem | null | undefined | false | 0 | '';

/** Where a menu opens: at a point, or under (or over) an anchor. */
export interface MenuPosition {
  x?: number;
  y?: number;
  anchor?: Element | null;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Viewport {
  innerWidth: number;
  innerHeight: number;
}

/** The class of an item's row. */
export function menuRowClass(item: MenuItem): string {
  return 'ctx-item' + (item.danger ? ' danger' : '') + (item.disabled ? ' disabled' : '') + (item.muted ? ' muted' : '');
}

/** The class of a side action's button. */
export function menuSideClass(side: MenuSideAction): string {
  return 'ctx-side' + (side.always ? ' ctx-side--always' : '');
}

/** The chevron of a row with a submenu (PICONS.chevronRight). */
export const chevronRight = (s = 11): string => PICONS.chevronRight(s);

/**
 * Where a menu of size w×h goes (placeMenu): at the point, or under the
 * anchor (over it when there is no room below), kept 8px inside the window.
 */
export function menuPlacement(
  size: { w: number; h: number },
  position: { x?: number; y?: number; anchorRect?: Rect | null },
  view: Viewport,
): { left: number; top: number } {
  const { w, h } = size;
  let left = position.x as number;
  let top = position.y as number;
  const rect = position.anchorRect;
  if (rect) {
    left = rect.left;
    top = rect.bottom + 4;
    if (top + h > view.innerHeight - 8) top = Math.max(8, rect.top - h - 4);
  }
  if (left + w > view.innerWidth - 8) left = Math.max(8, view.innerWidth - w - 8);
  if (top + h > view.innerHeight - 8) top = Math.max(8, view.innerHeight - h - 8);
  return { left, top };
}

/**
 * Where a submenu of size w×h goes beside its row: at the right, else at the
 * left; in a narrow window neither side may have room, and it stays inside, over the menu.
 */
export function submenuPlacement(size: { w: number; h: number }, row: Rect, view: Viewport): { left: number; top: number } {
  let left = row.right + 2;
  if (left + size.w > view.innerWidth - 8) left = Math.max(8, row.left - size.w - 2);
  let top = row.top - 5;
  if (top + size.h > view.innerHeight - 8) top = Math.max(8, view.innerHeight - size.h - 8);
  return { left, top };
}
