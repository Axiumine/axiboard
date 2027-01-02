// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar in a window of its own, as on the desktop (sidebar-window.web.ts for a computer). On a phone every window is
// this app: they know the same.
import { useEffect } from 'react';

import { useSidebar } from '@/layout/sidebar';
import { closeNativeWindow } from '../../modules/axiboard-window';
import { openWindow } from './open';
import type { WindowSpec } from './window-spec';

const SPEC: WindowSpec = { kind: 'sidebar' };

/** Moves the sidebar out of this window. */
export function detachSidebar(): void {
  if (openWindow(SPEC)) useSidebar.getState().setDetached(true);
}

/** Brings it back, from either window: its own closes. */
export function attachSidebar(): void {
  closeNativeWindow(JSON.stringify(SPEC));
  useSidebar.getState().setDetached(false);
}

/** In the main window: what it hears of the other. */
export function useSidebarLink(): void {}

/** In the sidebar's own window: closed in any way, the sidebar is back where it was. */
export function useSidebarWindow(): void {
  useEffect(() => () => useSidebar.getState().setDetached(false), []);
}
