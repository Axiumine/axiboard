// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Queue tab asks of the main process (src/main/merge-queue/ipc.ts): each argument comes from a page and is
// checked, and a failure is an answer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerMergeQueue } = require('../src/main/merge-queue/ipc');

function world(view = { enabled: true, repository: '/repo' }) {
  const handlers = new Map();
  const asked = [];
  const note =
    (name) =>
    async (...args) => {
      asked.push([name, ...args]);
    };
  const service = {
    view: () => ({ landing: 'direct', strategy: 'merge', unsupported: null, ...view }),
    repositories: async () => [],
    sharing: () => [],
    activate: async (...args) => {
      asked.push(['activate', ...args]);
      return { ok: true, repository: '/repo', warnings: [] };
    },
    deactivate: note('deactivate'),
    pause: note('pause'),
    resume: note('resume'),
    retry: note('retry'),
    cancel: note('cancel'),
    approve: note('approve'),
  };
  const dashboards = {
    open: (...args) => {
      asked.push(['open', ...args]);
      return { id: 'd1' };
    },
    input: (...args) => {
      asked.push(['input', ...args]);
    },
    resize: (...args) => {
      asked.push(['resize', ...args]);
    },
    close: (...args) => {
      asked.push(['close', ...args]);
    },
  };
  const ipcMain = { handle: (channel, fn) => handlers.set(channel, fn), on: (channel, fn) => handlers.set(channel, fn) };
  const fixers = {
    fixOf: () => null,
    auto: () => false,
    setAuto: (...args) => {
      asked.push(['setAuto', ...args]);
    },
    start: note('start'),
    forget: (...args) => {
      asked.push(['forget', ...args]);
    },
  };
  registerMergeQueue(ipcMain, {
    fixers,
    projectIds: () => ['p'],
    service,
    dashboards,
    engine: { failures: async () => [] },
    host: { squadMembers: () => [] },
    git: async () => ({ code: 1, stdout: '', stderr: '' }),
    program: () => null,
    checkCommand: () => '',
  });
  const call = (channel, ...args) => handlers.get(channel)({}, ...args);
  return { call, asked, service, handlers };
}

test('the state, the setup and the log of a project of the app', async () => {
  const { call } = world();
  assert.equal((await call('get-merge-queue', 'p')).enabled, true);
  assert.deepEqual((await call('get-merge-queue-setup', 'p')).repositories, []);
  assert.deepEqual(await call('read-merge-queue-log', 'p', 'a'), { error: 'There is no log for this entry.' });
  assert.deepEqual(await call('read-merge-queue-log', 'p', 7), { error: 'This is not an entry of the queue.' });
  for (const channel of ['get-merge-queue', 'get-merge-queue-setup', 'activate-merge-queue', 'deactivate-merge-queue', 'merge-queue-action', 'read-merge-queue-log', 'open-merge-queue-dashboard']) {
    assert.deepEqual(await call(channel, 'other'), { error: 'There is no such project.' }, channel);
  }
});

test('turning it on and off', async () => {
  const { call, asked } = world();
  assert.equal((await call('activate-merge-queue', 'p', { repository: '/repo', landing: 'approve', extra: 1 })).ok, true);
  for (const request of [null, { landing: 'direct' }, { repository: '/repo', landing: 'force' }]) {
    assert.deepEqual(await call('activate-merge-queue', 'p', request), { error: 'Choose a repository and how it lands.' });
  }
  assert.deepEqual(await call('deactivate-merge-queue', 'p'), { ok: true });
  assert.deepEqual(asked, [
    ['activate', 'p', { repository: '/repo', landing: 'approve' }],
    ['deactivate', 'p'],
    ['forget', 'p'],
  ]);
});

test('the actions of the tab, and nothing else; a failure is answered', async () => {
  const { call, asked, service } = world();
  for (const action of [{ op: 'pause' }, { op: 'resume' }, { op: 'approve', entryIds: ['a'] }, { op: 'retry', entryId: 'a' }, { op: 'cancel', entryId: 'b' }]) {
    assert.deepEqual(await call('merge-queue-action', 'p', action), { ok: true });
  }
  assert.deepEqual(asked, [
    ['pause', 'p'],
    ['resume', 'p'],
    ['approve', 'p', ['a']],
    ['retry', 'p', 'a'],
    ['cancel', 'p', 'b'],
  ]);
  for (const action of [null, { op: 'drop' }, { op: 'drop', entryId: 'a' }, { op: 'retry' }, { op: 'constructor' }, { op: 'approve' }, { op: 'approve', entryIds: [1] }]) {
    assert.deepEqual(await call('merge-queue-action', 'p', action), { error: 'This is not an action of the merge queue.' });
  }
  service.pause = async () => {
    throw new Error('busy');
  };
  assert.deepEqual(await call('merge-queue-action', 'p', { op: 'pause' }), { error: 'busy' });
});

test('the dashboard runs only where the queue is on', async () => {
  const { call, asked } = world();
  assert.deepEqual(await call('open-merge-queue-dashboard', 'p', { cols: 90, rows: 30 }), { id: 'd1' });
  call('merge-queue-dashboard-input', 'd1', 'q');
  call('resize-merge-queue-dashboard', 'd1', { cols: 91, rows: 31 });
  call('close-merge-queue-dashboard', 'd1');
  assert.deepEqual(asked, [
    ['open', '/repo', { cols: 90, rows: 30 }],
    ['input', 'd1', 'q'],
    ['resize', 'd1', { cols: 91, rows: 31 }],
    ['close', 'd1'],
  ]);
  for (const view of [
    { enabled: false, repository: '/repo' },
    { enabled: true, repository: null },
  ]) {
    assert.deepEqual(await world(view).call('open-merge-queue-dashboard', 'p', {}), { error: 'The merge queue of this project is not on.' });
  }
});

test('a fixer is started on a commit, and the automatic start is turned on and off', async () => {
  const { call, asked } = world();
  assert.deepEqual(await call('merge-queue-action', 'p', { op: 'start-fixer', entryId: 'a' }), { ok: true });
  assert.deepEqual(await call('merge-queue-action', 'p', { op: 'auto-fixer', on: true }), { ok: true });
  for (const action of [{ op: 'start-fixer' }, { op: 'auto-fixer', on: 'yes' }]) {
    assert.deepEqual(await call('merge-queue-action', 'p', action), { error: 'This is not an action of the merge queue.' });
  }
  assert.deepEqual(asked, [
    ['start', 'p', 'a'],
    ['setAuto', 'p', true],
  ]);
});
