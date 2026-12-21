// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's tests give the page a `window.api` that has only the members they use, and take it away again.
import type { WindowApi } from '../../src/common/ipc/types';
import { partly } from '../stand-in';

/** `window.api` made of `members`: the rest of the preload is not there. */
export function setApi(members: Partial<WindowApi>): void {
  Reflect.set(window, 'api', partly<WindowApi>(members));
}

/** A window without `api` at all, as a page the preload did not reach. */
export function clearApi(): void {
  Reflect.deleteProperty(window, 'api');
}

/** `window.api` with `members` added to what it has (all of it replaced where it had them). */
export function addApi(members: Partial<WindowApi>): void {
  const current: unknown = Reflect.get(window, 'api');
  Reflect.set(window, 'api', partly<WindowApi>({ ...(typeof current === 'object' ? current : null), ...members }));
}
