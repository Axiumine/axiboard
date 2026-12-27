// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What terminal-page.test.js and terminal-page-shortcuts.test.js share.

const { test } = require('node:test');
const { loadTerminalPage } = require('../../testing/terminal-page');

const S1 = { sessionId: 's1', projectPath: '/work/app', type: 'claude' };

function page(opts) {
  const p = loadTerminalPage(opts);
  test.after?.(() => p.close());
  return p;
}

/** Creates the session's terminal as app.js does: in sessionMap, then createTerminalEntry. */
function create(p, session) {
  p.run('sessionMap').set(session.sessionId, session);
  return p.window.createTerminalEntry(session);
}

/** What the page gets from the terminal scripts, by name. */
const PAGE_GLOBALS = [
  'isMac',
  'ESC_SYNC_START',
  'ESC_SYNC_END',
  'SYNC_BUFFER_TIMEOUT',
  'terminalWriteBuffers',
  'TERMINAL_THEME',
  'DEFAULT_TERMINAL_THEME',
  'appTerminalTheme',
  'getTerminalTheme',
  'terminalContrast',
  'terminalFontSize',
  'terminalInitialRows',
  'setTerminalFontSize',
  'clampTerminalFontSize',
  'createZoomWheelListener',
  'createTerminalZoomAddon',
  'isAtBottom',
  'safeFit',
  'fitAndScroll',
  'forgetTerminalHistory',
  'persistedTerminalSessions',
  'persistTerminalSession',
  'forgetPersistedTerminalSession',
  'rekeyTerminalHistory',
  'flushTerminalBuffer',
  'scheduleFlush',
  'createTerminalEntry',
  'wasIntentionalExit',
  'destroySession',
  'showSession',
  'setupDragAndDrop',
];

module.exports = { S1, page, create, PAGE_GLOBALS };
