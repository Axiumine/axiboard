// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Dimensions } from 'react-native';
import { create } from 'zustand';

import type { Hinge } from '@/layout/hinge';
import { layoutClass } from '@/layout/size';
import { ON_COMPUTER } from '@/shell/words';
import { loadPrefs, savePrefs } from '@/store/prefs';
import { isOnDesktop } from '../../modules/axiboard-window';

// A wide window (Samsung DeX, a tablet) is laid out as the desktop is: the
// sidebar on the left, the workspace on the right. It is the Surface Duo's
// two screens (DuoTabs, AppStack) with the sidebar where the hinge was, and a
// divider the user drags to make the sidebar wider or narrower.

export const SIDEBAR_MIN = 280;
export const SIDEBAR_MAX = 600;
export const SIDEBAR_DEFAULT = 360;
/** The band between the sidebar and the workspace: the divider's line. */
export const DIVIDER = 1;
/** What is left of the sidebar while it is in a window of its own: room for the button that brings it back. */
export const RAIL = 42;
/** The compact sidebar: its buttons alone, in a column. Wider where a finger may press them. */
export const COLUMN = ON_COMPUTER ? 42 : 52;
/** The workspace is never narrower than this, whatever the sidebar asks. */
export const WORKSPACE_MIN = 360;

/** A sidebar width that fits: whole dp, between its narrowest and widest, leaving the workspace its room. */
export function clampSidebar(width: number, windowWidth: number): number {
  const widest = Math.min(SIDEBAR_MAX, windowWidth - DIVIDER - WORKSPACE_MIN);
  return Math.round(Math.max(SIDEBAR_MIN, Math.min(width, widest)));
}

/** Where the sidebar ends in a window this wide, in dp; null when the window is not wide (under 744 dp). */
export function sidebarSplit(windowWidth: number, sidebarWidth: number): Hinge | null {
  if (layoutClass(windowWidth) !== 'expanded') return null;
  return { x: sidebarWidth === RAIL || sidebarWidth === COLUMN ? sidebarWidth : clampSidebar(sidebarWidth, windowWidth), width: DIVIDER };
}

const saved = loadPrefs().sidebarWidth;

/** The least side of a tablet's screen, in dp: a phone on its side is as wide as one, and has no compact sidebar. */
const TABLET = 600;
/** Whether the sidebar can be compact here: on a computer, on DeX and on a tablet. */
export function canCompact(): boolean {
  const { width, height } = Dimensions.get('screen');
  return ON_COMPUTER || isOnDesktop() || Math.min(width, height) >= TABLET;
}

interface Sidebar {
  width: number;
  isDetached: boolean;
  isCompact: boolean;
  setWidth(width: number): void;
  setDetached(isDetached: boolean): void;
  setCompact(isCompact: boolean): void;
  save(): void;
}

/** The width the user gave the sidebar and whether it is compact, kept between runs, and whether it is in a window of its own now. */
export const useSidebar = create<Sidebar>((set, get) => ({
  isCompact: loadPrefs().sidebarCompact === true,
  setCompact: (isCompact) => {
    set({ isCompact });
    savePrefs({ sidebarCompact: isCompact });
  },
  isDetached: false,
  setDetached: (isDetached) => set({ isDetached }),
  width: typeof saved === 'number' && Number.isFinite(saved) ? saved : SIDEBAR_DEFAULT,
  setWidth: (width) => set({ width }),
  save: () => savePrefs({ sidebarWidth: get().width }),
}));

/** Whether the sidebar is a column of buttons now. In a window of its own it is always whole. */
export const isColumn = ({ isDetached, isCompact }: Pick<Sidebar, 'isDetached' | 'isCompact'>): boolean => isCompact && !isDetached && canCompact();

/** How wide the sidebar is in this window. */
export function sidebarWidth(state: Pick<Sidebar, 'width' | 'isDetached' | 'isCompact'>): number {
  if (state.isDetached) return RAIL;
  return isColumn(state) ? COLUMN : state.width;
}
