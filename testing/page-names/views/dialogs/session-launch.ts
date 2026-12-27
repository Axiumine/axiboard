// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page global openRawTerminalSession of views/dialogs/session-launch.ts (the chain a session window or a project
// window replaces), for the tests that drive a page by it (testing/page-names/README.md).
import { getOpenRawTerminalSession, wrapOpenRawTerminalSession } from '../../../../src/renderer/views/dialogs/session-launch';
import type { OpenRawTerminalSessionFn } from '../../../../src/renderer/views/dialogs/session-launch';
import { pageWindow } from '../../publish';

/** The page global openRawTerminalSession as the chain: a read gives the current function, an assignment replaces it. */
export function publishOpenRawTerminalSession(target: Record<string, unknown> = pageWindow()): void {
  Object.defineProperty(target, 'openRawTerminalSession', {
    configurable: true,
    enumerable: true,
    get: () => getOpenRawTerminalSession(),
    set: (fn: OpenRawTerminalSessionFn) => {
      wrapOpenRawTerminalSession(() => fn);
    },
  });
}
