// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { requireOptionalNativeModule } from 'expo';

// Tabs in windows of their own (Android: WindowActivity), on the same app and
// connection. Elsewhere, and with an app built before this module, none.

type Native = {
  open(window: string, title: string): boolean;
  isOnDesktop?(): boolean;
  close?(window: string): void;
  watchPaletteKey?(): void;
  addListener?(event: 'onPaletteKey', listener: () => void): { remove(): void };
};

const native = requireOptionalNativeModule<Native>('AxiboardWindow');

/** Whether this build can open windows. */
export const windowsAvailable = !!native;

/** Whether the window in front is on a desktop: Samsung DeX, or a monitor. An app built before it was asked says no. */
export function isOnDesktop(): boolean {
  return native?.isOnDesktop?.() ?? false;
}

/** Opens `window` (what WindowRoot shows, as JSON) titled `title`; false when it cannot. */
export function openNativeWindow(window: string, title: string): boolean {
  return native ? native.open(window, title) : false;
}

/** Closes the windows that show `window`. */
export function closeNativeWindow(window: string): void {
  native?.close?.(window);
}

/** Calls `onKey` at Ctrl+Shift+P (or Meta) on a hardware keyboard; gives back what stops it. */
export function watchPaletteKey(onKey: () => void): () => void {
  if (!native?.watchPaletteKey || !native.addListener) return () => {};
  const listening = native.addListener('onPaletteKey', onKey);
  native.watchPaletteKey();
  return () => listening.remove();
}
