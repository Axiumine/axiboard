// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Turning a queue off with commits still waiting: their senders are told, unless another project keeps the queue.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ownGitConfig, makeRepo, memoryStore, fakeProgram } = require('../testing/merge-queue-repo');
ownGitConfig();

const { world } = require('../testing/merge-queue-sessions');
const { runGit } = require('../src/main/factory/git-run');
const { MergeQueueService } = require('../src/main/merge-queue/service');

function serviceOf(projects, turned) {
  const entries = [
    { id: 'x', state: 'queued', commit: null },
    { id: 'y', state: 'landed', commit: null },
  ];
  const engine = {
    status: async () => ({ targetBranch: 'main', entries, paused: true }),
    events: async () => [],
  };
  return new MergeQueueService({
    engine,
    git: runGit,
    run: fakeProgram(),
    program: () => 'git-mq',
    store: memoryStore(),
    projects: () => projects,
    checkCommand: () => '',
    platform: 'linux',
    emit: () => {},
    warn: () => {},
    endPrograms: () => {},
    turnedOff: (projectId, ids) => turned.push([projectId, ids]),
  });
}

test('the waiting commits are named when the last project turns the queue off', async () => {
  const repo = makeRepo({ 'package.json': JSON.stringify({ scripts: { test: 'node check.js' } }) });
  const turned = [];
  const service = serviceOf(
    [
      { id: 'a', name: 'First', folders: [repo.root] },
      { id: 'b', folders: [repo.root] },
    ],
    turned,
  );
  await service.activate('a');
  await service.activate('b');
  fs.mkdirSync(path.join(repo.root, '.git', 'mq'), { recursive: true });
  await service.tick();
  assert.deepEqual(
    service.sharing('b', repo.root).map((other) => other.name),
    ['First'],
  );
  await service.deactivate('a');
  assert.deepEqual(turned, []);
  await service.deactivate('b');
  assert.deepEqual(turned, [['b', ['x']]]);
  service.stop();
});

test('each sender is told once that its commit will not land', async () => {
  const w = world();
  w.work(w.one, 'b.txt');
  const sent = (await w.call('s1', 'land')).value;
  await w.outcomes.turnedOff('p', [sent.id, 'nobody']);
  await w.outcomes.turnedOff('p', [sent.id]);
  assert.equal(w.host.messages.length, 1);
  assert.match(w.host.messages[0].body, /turned off/);
});
