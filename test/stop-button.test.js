// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The window's Stop (confirmAndStopSession, app/shell/running.ts): the terminal closes
// anyway, and when OpenCode's service could not confirm that the agent stopped,
// the user is told.
const { rendererScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

// R22a: the shell's running.ts, as a classic script (it reads the page's globals by bare name, so the stubs below are what it finds).
const source = rendererScript({ modules: ['app/shell/running'], names: ['confirmAndStopSession'] });

function setup(answer) {
  const seen = { alerts: [], stops: [], refreshed: 0 };
  const shown = { style: { display: '' } };
  const context = vm.createContext({
    confirm: () => true,
    alert: (text) => {
      seen.alerts.push(text);
    },
    window: {
      api: {
        stopSession: async (id) => {
          seen.stops.push(id);
          return answer;
        },
      },
    },
    activePtyIds: new Set(['s1']),
    gridViewActive: false,
    activeSessionId: 's1',
    setActiveSession: () => {},
    terminalHeader: shown,
    placeholder: shown,
    refreshSidebar: () => {
      seen.refreshed += 1;
    },
  });
  vm.runInContext(source, context);
  return { context, seen };
}

test('a Stop that could not be confirmed says so, and the session is closed in the window as always', async () => {
  const sentence = 'Axiboard could not confirm that this session stopped.';
  const unsure = setup({ ok: false, error: sentence, unconfirmed: true, automations: 'not checked' });
  await unsure.context.confirmAndStopSession('s1');
  assert.deepEqual(unsure.seen.alerts, [sentence]);
  assert.deepEqual([unsure.seen.stops, unsure.context.activePtyIds.has('s1'), unsure.seen.refreshed], [['s1'], false, 1]);
  for (const answer of [{ ok: true }, { ok: true, automations: 2 }, { ok: false, error: 'not running' }, undefined]) {
    const plain = setup(answer);
    await plain.context.confirmAndStopSession('s1');
    assert.deepEqual(plain.seen.alerts, [], JSON.stringify(answer));
  }
});
