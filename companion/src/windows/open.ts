// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useContext } from 'react';

import { hasSidebar, useTwoPanes } from '@/layout/hinge';
import { useWindowWidth } from '@/layout/size';
import { ON_COMPUTER } from '@/shell/words';

import { isOnDesktop, openNativeWindow, windowsAvailable } from '../../modules/axiboard-window';
import { InSidebar } from './in-sidebar';
import { windowTitle, type WindowSpec } from './window-spec';

/**
 * Whether the app is laid out as on a computer, beside its sidebar: on a computer, and in a wide window of DeX or of a tablet.
 * Not on a phone nor on a Duo, and not with a build that has no windows module.
 */
export function useBesideSidebar(): boolean {
  const twoPanes = useTwoPanes();
  const isSidebar = useContext(InSidebar);
  return windowsAvailable && (ON_COMPUTER || isSidebar || (twoPanes && hasSidebar()));
}

/**
 * Whether the buttons that open something in a window of its own show: where
 * windows sit side by side. On a computer and on DeX always, however narrow
 * this window is; on a tablet beside the sidebar. Not on a phone by itself
 * nor on a Duo.
 */
export function useCanOpenWindows(): boolean {
  const beside = useBesideSidebar();
  // The window can go from the phone to the monitor: its size changes, and this is asked again.
  useWindowWidth();
  return beside || (windowsAvailable && isOnDesktop());
}

/** Opens `spec` in a window of its own, titled with the `name` of its project or session; false when this build cannot. */
export function openWindow(spec: WindowSpec, name?: string): boolean {
  return openNativeWindow(JSON.stringify(spec), windowTitle(spec, name));
}
