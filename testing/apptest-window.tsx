// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the app shell (src/renderer/app) put on the test's window: the preload's api, or none of it.
import type { WindowApi } from '../src/common/ipc/types';
import { partly } from './stand-in';

/** `api` as the page's window.api: the members a test gives, the others are not there. */
export function setApi(api: Partial<WindowApi>): void {
  window.api = partly<WindowApi>(api);
}

/** A window with no api at all (a page loaded without the preload). */
export function dropApi(): void {
  Reflect.deleteProperty(window, 'api');
}

/** An api that answers each member by `answer(name)`, for a test whose callbacks are all kept the same way. */
export function setApiProxy(answer: (name: string) => unknown): void {
  setApi(new Proxy<Partial<WindowApi>>({}, { get: (_target, name: string) => answer(name) }));
}
