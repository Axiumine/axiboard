// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals launchNewSession and openSession of app/shell/open-session.ts: their chains, which the windows that
// still replace them assigned (the reading gives the chain's current function, an assignment replaces it), for the tests
// that drive a page by them (testing/page-names/README.md).
import { sessionOpeners, wrapLaunchNewSession, wrapOpenSession } from '../../../../src/renderer/app/shell/open-session';
import type { LaunchNewSessionFn, OpenSessionFn } from '../../../../src/renderer/app/shell/open-session';

export function publishSessionOpeners(target: object = window): void {
  Object.defineProperty(target, 'launchNewSession', {
    configurable: true,
    enumerable: true,
    get: () => sessionOpeners().launchNewSession,
    set: (fn: LaunchNewSessionFn) => {
      wrapLaunchNewSession(() => fn);
    },
  });
  Object.defineProperty(target, 'openSession', {
    configurable: true,
    enumerable: true,
    get: () => sessionOpeners().openSession,
    set: (fn: OpenSessionFn) => {
      wrapOpenSession(() => fn);
    },
  });
}
