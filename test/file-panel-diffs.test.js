// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

/** The panel module (views/files/file-panel.ts) as a classic script: its IPC wiring, diff closing and diff answers. */
const panelScript = require('../testing/file-panel-classic').filePanelScript({
  names: ['wireIpcListeners', 'closeDiffByDiffId', 'handleDiffAction', 'getSessionState', 'currentPanel'],
});

/** The panel's IPC wiring and diff closing, with one session's diff tab open. */
function harness(tab) {
  const listeners = {};
  const window = {
    api: new Proxy(
      {},
      {
        get: (_, name) => (callback) => {
          listeners[name] = callback;
        },
      },
    ),
  };
  const context = vm.createContext({ window, localStorage: { getItem: () => null } });
  vm.runInContext(panelScript, context);
  const state = context.getSessionState('s1');
  Object.assign(state, { currentTab: tab, panelVisible: true, explorerVisible: false });
  context.currentPanel.sessionId = 's1';
  context.wireIpcListeners();
  return { state, listeners };
}

test('a diff answered elsewhere closes its tab in the window', () => {
  const { state, listeners } = harness({ type: 'diff', diffId: 'd1', resolved: false });
  listeners.onMcpDiffResolved('s1', 'd2', 'accept');
  assert.equal(state.currentTab.diffId, 'd1', 'another diff leaves this one alone');
  listeners.onMcpDiffResolved('s1', 'd1', 'accept');
  assert.equal(state.currentTab, null);
  assert.equal(state.panelVisible, false);
});

test('a diff the window answered itself stays as the window left it', () => {
  const tab = { type: 'diff', diffId: 'd1', resolved: true };
  const { state, listeners } = harness(tab);
  listeners.onMcpDiffResolved('s1', 'd1', 'reject');
  assert.equal(state.currentTab, tab);
});

test('an answer the window gives second is not taken: the tab closes and says so', async () => {
  for (const won of [true, false]) {
    const alerts = [];
    const tab = { type: 'diff', diffId: 'd1', resolved: false, newContent: 'x', editorView: null };
    const window = { api: { mcpDiffResponse: async () => won }, alert: (text) => alerts.push(text) };
    const context = vm.createContext({ window, localStorage: { getItem: () => null } });
    vm.runInContext(panelScript, context);
    const state = context.getSessionState('s1');
    Object.assign(state, { currentTab: tab, panelVisible: true, explorerVisible: false });
    context.currentPanel.sessionId = 's1';
    await context.handleDiffAction('s1', tab, 'accept');
    assert.equal(state.currentTab === null, !won, `won=${won}`);
    assert.deepEqual(alerts.length, won ? 0 : 1);
  }
});
