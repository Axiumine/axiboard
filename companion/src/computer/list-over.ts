// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list that a compact sidebar opens over the workspace, which does not move: under the mouse for as long as it stays
// there, or until something else is pressed when its button is. Who draws it: ListOver; its buttons: SideColumn.
import { create } from 'zustand';

/** How long the mouse is over a button before its list opens, and less once one is open: it is then going along them. */
const OPEN_MS = 160;
const NEXT_MS = 60;
/** How long after the mouse left the list closes: from the list or its button, and for a button that has none. */
const CLOSE_MS = 260;
const LEFT_MS = 200;

export interface ListOverState {
  /** The tab whose list is open; null: none. */
  tab: string | null;
  /** The last one opened: it stays drawn, out of sight, where it was left. */
  drawn: string | null;
  /** Opened with a press: the mouse that leaves does not close it. */
  isPinned: boolean;
  /** The navigation of the screen of the tabs, where the lists are when the sidebar is whole. */
  navigation: unknown;
  /** The name of the button under the mouse, and how far down it is; for the ones with no list. */
  tip: { label: string; y: number } | null;
}

export const useListOver = create<ListOverState>(() => ({ tab: null, drawn: null, isPinned: false, navigation: null, tip: null }));

/** Shows a list in the sidebar, once it is whole: what the tabs do for their strip. */
export const inSidebar: { show: (tab: string) => void } = { show: () => {} };

let timer: ReturnType<typeof setTimeout> | undefined;

function openList(tab: string, isPinned: boolean): void {
  clearTimeout(timer);
  useListOver.setState({ tab, drawn: tab, isPinned, tip: null });
}

export function closeList(): void {
  clearTimeout(timer);
  useListOver.setState({ tab: null, isPinned: false });
}

function closeSoon(ms: number): void {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!useListOver.getState().isPinned) closeList();
  }, ms);
}

/** The mouse is over the button of a list. */
export function overButton(tab: string): void {
  clearTimeout(timer);
  const open = useListOver.getState().tab;
  if (open !== tab) timer = setTimeout(() => openList(tab, useListOver.getState().isPinned), open ? NEXT_MS : OPEN_MS);
}

/** The mouse is over a button that has no list. */
export const overOther = (): void => closeSoon(LEFT_MS);

/** The mouse left a button, or the list. */
export const leaveList = (): void => closeSoon(CLOSE_MS);

/** The mouse is over the list. */
export const overList = (): void => clearTimeout(timer);

/** A press on the button of a list: open until something else is pressed, or closed when it was so already. */
export function pressButton(tab: string): void {
  const now = useListOver.getState();
  if (now.tab === tab && now.isPinned) closeList();
  else openList(tab, true);
}

/** A press in the list: it stays open from here on, as what was pressed may have opened a menu or a dialog. */
export function keepList(): void {
  clearTimeout(timer);
  if (!useListOver.getState().isPinned) useListOver.setState({ isPinned: true });
}
