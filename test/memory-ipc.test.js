// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Activity tab asks about memory.md (src/main/activity/memory-ipc.ts):
// nothing of the disk is touched while the project's switch is off, and every
// argument is checked.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');
const paths = require('../testing/paths');

const { registerMemory } = require(paths.file('src/main/activity/memory-ipc'));

const OFF = { error: "Turn on Project memory updates in the project's settings first." };
let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-ipc-'));
  fs.writeFileSync(path.join(root, 'memory.md'), 'before\n');
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function setup(settings = { index: true, memory: true }) {
  const launches = [];
  let minute = 0;
  const ipc = fakeIpc();
  registerMemory(ipc.ipcMain, wrappers, {
    service: { settings: () => settings },
    projectOf: (id) => (id === 'p1' || id === 'bare' ? { id, name: 'Demo', folders: id === 'p1' ? [root, '/other'] : [] } : null),
    review: {
      launcher: {
        launch: async (request) => {
          launches.push(request);
          return { sessionId: 'new1' };
        },
      },
      placeOf: () => ({ target: { projectPath: root } }),
      now: () => new Date(Date.UTC(2026, 11, 20, 10, minute++)),
    },
  });
  return { invoke: ipc.invoke, launches };
}

test('off, or without the index, every channel refuses and nothing is written', async () => {
  for (const settings of [{ index: true, memory: false }, { index: true }, { index: false, memory: true }]) {
    const { invoke, launches } = setup(settings);
    for (const channel of ['get-activity-memory', 'start-memory-update', 'restore-memory']) {
      assert.deepEqual(await invoke(channel, 'p1', 'name', 'hash'), OFF, channel);
    }
    assert.equal(launches.length, 0);
    assert.deepEqual(fs.readdirSync(root), ['memory.md']);
  }
});

test('a project that is not there, or has no folder, gets an error', async () => {
  const { invoke } = setup();
  for (const channel of ['get-activity-memory', 'start-memory-update', 'restore-memory']) {
    for (const id of ['nope', 'bare', 7, undefined]) assert.deepEqual(await invoke(channel, id), { error: 'There is no such project.' }, `${channel} ${id}`);
  }
});

test("on, the state is read, a session started and a copy restored in the project's own folder", async () => {
  const { invoke, launches } = setup();
  assert.equal((await invoke('get-activity-memory', 'p1')).copies, 0);
  assert.deepEqual(await invoke('start-memory-update', 'p1'), { sessionId: 'new1' });
  assert.equal(launches[0].projectId, 'p1');
  fs.writeFileSync(path.join(root, 'memory.md'), 'after\n');
  const { copy, hash } = await invoke('get-activity-memory', 'p1');
  for (const wrong of [[], [copy.name], [5, hash], [copy.name, null]]) {
    assert.deepEqual(await invoke('restore-memory', 'p1', ...wrong), { error: 'That copy of memory.md cannot be read.' });
  }
  assert.match((await invoke('restore-memory', 'p1', copy.name, hash)).saved, /^memory-before-restore-/);
  assert.equal(fs.readFileSync(path.join(root, 'memory.md'), 'utf8'), 'before\n');
});
