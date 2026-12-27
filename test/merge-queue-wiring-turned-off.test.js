// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main.ts's merge queue (src/main/app/merge-queue-wiring.ts) does when the service says the queue of a repository
// was turned off under commits that waited: the sessions that sent them are told. The service is a stand-in that keeps
// what it is made with; the outcomes are the real ones.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { memoryStore } = require('../testing/merge-queue-repo');
const { fakeHost } = require('../testing/merge-queue-sessions');
const { saveSent, readSent } = require(paths.file('src/main/merge-queue/settings'));

/** The wiring over a service that only keeps what it is given; the real modules come back after the test. */
function wiringOverStandInService(t, made) {
  const servicePath = require.resolve(paths.file('src/main/merge-queue/service'));
  const wiringPath = require.resolve(paths.file('src/main/app/merge-queue-wiring'));
  const real = require(servicePath);
  const kept = [servicePath, wiringPath].map((id) => [id, require.cache[id]]);
  t.after(() => {
    for (const [id, module] of kept) {
      if (module === undefined) delete require.cache[id];
      else require.cache[id] = module;
    }
  });
  class MergeQueueService {
    constructor(deps) {
      made.push(deps);
    }

    onEvent() {}
  }
  require.cache[servicePath] = { ...require.cache[servicePath], exports: { ...real, MergeQueueService } };
  delete require.cache[wiringPath];
  return require(wiringPath);
}

test('a queue turned off with a commit waiting tells the session that sent it, once', async (t) => {
  const made = [];
  const { createMergeQueue } = wiringOverStandInService(t, made);
  const store = memoryStore();
  const host = fakeHost();
  host.setSessionLaunch('s1', { launchedBy: null, squadId: 'sq', squadName: 'lead' });
  host.open('s1', '/repo');
  saveSent(store, 'p', { e1: 'lead@sq' });
  createMergeQueue({
    db: { ...store, database: memoryDatabase(), listProjects: () => [{ id: 'p', name: 'P', root: '/repo' }], listProjectFolders: () => [] },
    claudeAccounts: { has: () => false, configDir: () => null },
    ipcMain: fakeIpc().ipcMain,
    projects: { claudeAccountOf: () => null, onProjectDeleted: () => {}, addBriefSection: () => {}, syncProjectBrief: async () => {} },
    emit: () => {},
    log: { warn: () => {} },
    sessions: { queueHost: host, fixerHost: {}, serveQueue: () => {} },
  });
  assert.equal(made.length, 1);
  assert.equal(made[0].turnedOff('p', ['e1']), undefined, 'the service does not wait for it');
  for (let i = 0; i < 100 && !host.messages.length; i += 1) {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
  assert.equal(host.messages.length, 1);
  const [message] = host.messages;
  assert.deepEqual([message.squadId, message.from, message.to], ['sq', 'queue', 'lead']);
  assert.match(`${message.subject} ${message.body}`, /e1/);
  assert.deepEqual(
    host.woken.map(([id]) => id),
    ['s1'],
  );
  assert.deepEqual(readSent(store, 'p'), {});
});
