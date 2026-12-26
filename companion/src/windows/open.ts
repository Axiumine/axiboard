// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { hasSidebar, useTwoPanes } from '@/layout/hinge';
import { ON_COMPUTER } from '@/shell/words';

import { openNativeWindow, windowsAvailable } from '../../modules/axiboard-window';
import { windowTitle, type WindowSpec } from './window-spec';

/**
 * Whether the buttons that open a tab in a window of its own show: where
 * windows sit side by side (DeX, a tablet's wide window, beside the sidebar),
 * with a build that has the windows module. Not on a phone nor on a Duo. On a
 * computer always: its windows are windows however narrow one is.
 */
export function useCanOpenWindows(): boolean {
  const twoPanes = useTwoPanes();
  return windowsAvailable && (ON_COMPUTER || (twoPanes && hasSidebar()));
}

/** Opens `spec` in a window of its own, titled with the `name` of its project or session; false when this build cannot. */
export function openWindow(spec: WindowSpec, name?: string): boolean {
  return openNativeWindow(JSON.stringify(spec), windowTitle(spec, name));
}
