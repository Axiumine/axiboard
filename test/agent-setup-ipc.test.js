// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's agent setup as a paired device reads it (src/main/ipc/agent-setup.ts): the same files, without where they
// are on this computer and without a line of local.sh, which may hold secrets.
const srcPaths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { addSink } = require(srcPaths.file('src/main/broadcast.ts'));
const { registerAgentSetup } = require(srcPaths.file('src/main/ipc/agent-setup.ts'));

const LINES = [{ type: 'add', text: 'export TOKEN=abc' }];
const file = (shown) => ({ path: shown, file: `/home/x/${shown}`, status: 'changed', reordered: false, lines: LINES });

test('a device gets the files without their place, and nothing of what local.sh says', () => {
  const ipc = fakeIpc();
  let answer = { ok: true, hash: 'h', files: [file('.mcp.json'), file('api/Local.sh')] };
  registerAgentSetup(ipc.ipcMain, { changes: () => answer, accept: () => ({ ok: true }) });
  assert.equal(ipc.invoke('get-agent-setup-changes', 'p1').files[1].lines, LINES);
  const told = ipc.invoke('get-agent-setup-changes-device', 'p1');
  assert.deepEqual(told, {
    ok: true,
    hash: 'h',
    files: [
      { path: '.mcp.json', status: 'changed', reordered: false, lines: LINES },
      { path: 'api/Local.sh', status: 'changed', reordered: false, lines: [], readOnComputer: true },
    ],
  });
  assert.ok(!JSON.stringify(told.files[1]).includes('TOKEN') && !JSON.stringify(told).includes('/home/x'));
  answer = { ok: false, error: 'No such project' };
  assert.deepEqual(ipc.invoke('get-agent-setup-changes-device', 'p2'), answer);
});

test('the files to review are counted for the Overview, and a review is told with its project', () => {
  const ipc = fakeIpc();
  const told = [];
  const stop = addSink((...event) => {
    told.push(event);
  });
  const asked = [];
  let ok = false;
  registerAgentSetup(ipc.ipcMain, {
    changes: () => null,
    waiting: (id) => {
      asked.push(id);
      return [{ folder: '/f', files: 2 }];
    },
    accept: (id, hash) => {
      asked.push(id, hash);
      return { ok };
    },
  });
  assert.deepEqual(ipc.invoke('count-agent-setup-changes', 'p1'), [{ folder: '/f', files: 2 }]);
  ipc.invoke('accept-agent-setup', 'p1', 'h');
  assert.deepEqual(told, [], 'one that was refused is not told');
  ok = true;
  ipc.invoke('accept-agent-setup', 'p1', 'h');
  assert.deepEqual([told, asked], [[['agent-setup-reviewed', ['p1']]], ['p1', 'p1', 'h', 'p1', 'h']]);
  stop?.();
});
