// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of app/shell/state.ts (app.js's state, until R23c read by bare name by the classic scripts), for the
// tests that drive a page by them (testing/page-names/README.md): the lets as accessors over the store bridge, the Maps and
// Sets, the element getters. `extra` adds getters for values made later (planPanel at boot).
import { installBridge } from '../../../../src/renderer/state/bridge';
import {
  ACTIVE_SESSION_KEY,
  ELEMENT_IDS,
  LAST_TAB_KEY,
  POLL_FAST_MS,
  POLL_IDLE_MS,
  REMEMBERED_TABS,
  RESOURCE_STATUS_MS,
  SESSION_NOTICES_KEY,
  SIDEBAR_MIN_WIDTH,
  app,
  attentionSessions,
  el,
  ideLostSessions,
  openSessions,
  pendingSessions,
  responseReadySessions,
  searchExcluded,
  sessionBusyState,
  sessionEventTimes,
  sessionMap,
  sessionSubagentState,
} from '../../../../src/renderer/app/shell/state';
import { byName, keysOf } from '../../../must';

let published = false;

/** Publish app.js's globals on `target`: the lets as accessors over the bridge, the consts as the same objects, the elements as getters. Idempotent. */
export function publishAppState(extra: Record<string, () => unknown> = {}, target: object = window): void {
  const define = (name: string, desc: PropertyDescriptor): void => {
    Object.defineProperty(target, name, { configurable: true, enumerable: true, ...desc });
  };
  for (const [name, get] of Object.entries(extra)) define(name, { get });
  if (published && target === window) return;
  if (target === window) published = true;
  installBridge();
  for (const name of keysOf(app)) {
    define(name, {
      get: () => app[name],
      set: (v: never) => {
        app[name] = v;
      },
    });
  }
  const consts: Record<string, unknown> = {
    openSessions,
    pendingSessions,
    searchExcluded,
    attentionSessions,
    responseReadySessions,
    sessionBusyState,
    sessionSubagentState,
    sessionEventTimes,
    ideLostSessions,
    ACTIVE_SESSION_KEY,
    REMEMBERED_TABS,
    LAST_TAB_KEY,
    SESSION_NOTICES_KEY,
    POLL_FAST_MS,
    POLL_IDLE_MS,
    SIDEBAR_MIN_WIDTH,
    RESOURCE_STATUS_MS,
  };
  for (const [name, value] of Object.entries(consts)) define(name, { value, writable: true });
  define('sessionMap', { get: () => sessionMap() });
  for (const name of keysOf(ELEMENT_IDS)) define(name, { get: () => el(name) });
  byName(target)._openSessions = openSessions;
}
