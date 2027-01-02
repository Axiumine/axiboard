// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createContext, useContext } from 'react';
import { Platform, useWindowDimensions } from 'react-native';

/** Window size classes, aligned with Material's: phones, small tablets and split screens, full tablets. */
export type LayoutClass = 'compact' | 'medium' | 'expanded';

/** The class of a window `width` in dp: < 600 compact, 600 to 743 medium, >= 744 expanded. */
export function layoutClass(width: number): LayoutClass {
  if (width < 600) return 'compact';
  if (width < 744) return 'medium';
  return 'expanded';
}

/**
 * The width of the area a view lives in, when it is not the whole window: one
 * screen of a Surface Duo (AppStack sets it per screen). Read it through the hooks
 * below, never from the window: lint keeps useWindowDimensions in this folder.
 */
export const AreaWidth = createContext<number | null>(null);

/** The width the app has where this view is: the window, or one screen of a Surface Duo. */
export function useAreaWidth(): number {
  const area = useContext(AreaWidth);
  const { width } = useWindowDimensions();
  return area ?? width;
}

/** The width of the whole window, whatever area a view lives in. */
export function useWindowWidth(): number {
  return useWindowDimensions().width;
}

/** The height of the window (a Surface Duo's two screens share it). */
export function useWindowHeight(): number {
  return useWindowDimensions().height;
}

/** Whether a window `height` in dp is low, by Material's classes: a phone on its side, or half of a split screen. */
export const isLowWindow = (height: number): boolean => height < 480;

/** How much bigger than usual the phone asks for text to be, in its settings: 1 where it does not. */
export function useTextScale(): number {
  return useWindowDimensions().fontScale;
}

/**
 * Pixels per dp, which Android's display size setting changes under a running app; always 0 elsewhere, where nothing is
 * to be drawn anew (a computer's changes with its zoom).
 */
export function useDisplaySize(): number {
  const { scale } = useWindowDimensions();
  return Platform.OS === 'android' ? scale : 0;
}

/** Whether the window is wider than a phone's, whatever part of it this is drawn in: for what a phone does not have at all. */
export function useWideWindow(): boolean {
  return layoutClass(useWindowDimensions().width) !== 'compact';
}

/** The class of the area now (it follows rotation, Split View, multi-window and a Surface Duo's screens). */
export function useLayoutClass(): LayoutClass {
  return layoutClass(useAreaWidth());
}

/**
 * The width the project workspace has. For now the whole area; once the
 * desktop shell has a sidebar this subtracts it, and every tab reads this.
 */
export function useWorkspaceWidth(): number {
  return useAreaWidth();
}
