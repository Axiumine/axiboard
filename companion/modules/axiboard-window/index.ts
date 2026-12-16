// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { requireOptionalNativeModule } from 'expo';

// Tabs in windows of their own (Android: WindowActivity), on the same app and
// connection. Elsewhere, and with an app built before this module, none.

type Native = { open(window: string, title: string): boolean };

const native = requireOptionalNativeModule<Native>('AxiboardWindow');

/** Whether this build can open windows. */
export const windowsAvailable = !!native;

/** Opens `window` (what WindowRoot shows, as JSON) titled `title`; false when it cannot. */
export function openNativeWindow(window: string, title: string): boolean {
  return native ? native.open(window, title) : false;
}
