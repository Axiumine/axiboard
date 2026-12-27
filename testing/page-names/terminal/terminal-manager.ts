// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of terminal/terminal-manager.ts (the classic terminal-manager script's names: app.js, grid-view.js,
// tile-view.js, session-window.js... used them by name), for the tests that drive a page by them
// (testing/page-names/README.md). showSession is the chain: a read gives the current function, an assignment replaces it.
import {
  ESC_SYNC_END,
  ESC_SYNC_START,
  SYNC_BUFFER_TIMEOUT,
  createTerminalEntry,
  currentShowSession,
  decodeOsc52Payload,
  destroySession,
  fitAndScroll,
  flushTerminalBuffer,
  forgetPersistedTerminalSession,
  forgetTerminalHistory,
  isAtBottom,
  parsePersistedTerminalSessions,
  persistTerminalSession,
  persistedTerminalRecord,
  persistedTerminalSessions,
  rekeyTerminalHistory,
  restoredTerminalHistoryAnsi,
  safeFit,
  scheduleFlush,
  setupDragAndDrop,
  setupTerminalKeyBindings,
  shouldSendSpaceDirectly,
  terminalBufferText,
  terminalWriteBuffers,
  wasIntentionalExit,
  wrapShowSession,
} from '../../../src/renderer/terminal/terminal-manager';
import { isMac } from '../../../src/renderer/terminal/platform';
import type { ShowSessionFn } from '../../../src/renderer/terminal/terminal-manager';
import { pageWindow, publishAccessor, publishValues } from '../publish';
import type { Target } from '../publish';

export function installTerminalManager(target: Target = pageWindow()): void {
  publishValues(target, {
    isMac: isMac(),
    ESC_SYNC_START,
    ESC_SYNC_END,
    SYNC_BUFFER_TIMEOUT,
    terminalWriteBuffers,
    shouldSendSpaceDirectly,
    decodeOsc52Payload,
    setupTerminalKeyBindings,
    isAtBottom,
    safeFit,
    fitAndScroll,
    terminalBufferText,
    restoredTerminalHistoryAnsi,
    forgetTerminalHistory,
    persistedTerminalRecord,
    parsePersistedTerminalSessions,
    persistedTerminalSessions,
    persistTerminalSession,
    forgetPersistedTerminalSession,
    rekeyTerminalHistory,
    flushTerminalBuffer,
    scheduleFlush,
    createTerminalEntry,
    wasIntentionalExit,
    destroySession,
  });
  publishAccessor(target, 'showSession', currentShowSession, (fn: ShowSessionFn) => {
    wrapShowSession(() => fn);
  });
  publishValues(target, { setupDragAndDrop });
}
