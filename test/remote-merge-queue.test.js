// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's merge queue for a paired phone (src/main/remote-merge-queue.ts): the Queue tab's own handlers behind it,
// the repository by its name, and nothing that turns the queue on or off.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');

const { createRemoteApi } = require(paths.file('remote-api'));
const ipcRegistry = require(paths.file('ipc-registry'));
const { registerMergeQueue } = require('../src/main/merge-queue/ipc');
require(paths.file('remote-merge-queue'));

const api = createRemoteApi({ getHandler: ipcRegistry.getHandler });
const asked = [];
/** How the queue's approval ends: at once, unless a test says otherwise. */
let approving = async () => {};
let view = { enabled: true, repository: '/home/someone/work/shop', landing: 'approve', strategy: 'merge', unsupported: null };

/** The Queue tab's handlers over a queue that only records what it is asked, registered where the phone's methods look. */
function register() {
  const ipc = fakeIpc();
  ipcRegistry.install(ipc.ipcMain);
  const act = (name) => async (...args) => { asked.push([name, ...args]); };
  registerMergeQueue(ipc.ipcMain, {
    projectIds: () => ['p'],
    service: {
      view: () => view, repositories: async () => [], pause: act('pause'), resume: act('resume'), approve: (...args) => { asked.push(['approve', ...args]); return approving(); },
      retry: act('retry'), cancel: act('cancel'), activate: act('activate'), deactivate: act('deactivate'),
    },
    fixers: { fixOf: () => null, auto: () => true, setAuto: act('auto'), start: act('start-fixer'), forget: () => {} },
    engine: { failures: async () => [] },
    host: { squadMembers: () => [] },
    dashboards: { open: () => ({ id: 'd' }), input: () => {}, resize: () => {}, close: () => {} },
  });
}

test('before the queue of the app is there, the state and an action say so', async () => {
  const missing = { result: { error: 'The merge queue is not running on this computer.' } };
  assert.deepEqual(await api.call('get-merge-queue', ['p']), missing);
  assert.deepEqual(await api.call('merge-queue-action', ['p', { op: 'pause' }]), missing);
});

test('with the handlers of the Queue tab', async (t) => {
  register();

  await t.test('the state is the tab\'s, with the repository by the name of its folder', async () => {
    const { result } = await api.call('get-merge-queue', ['p']);
    assert.equal(result.repository, 'shop');
    assert.deepEqual([result.enabled, result.landing, result.autoFixer, result.items], [true, 'approve', true, []]);
    assert.equal(JSON.stringify(result).includes('/home/'), false);
  });

  await t.test('a queue that is off has no repository, and an unknown project is refused as the tab refuses it', async () => {
    view = { ...view, enabled: false, repository: null };
    assert.equal((await api.call('get-merge-queue', ['p'])).result.repository, null);
    assert.deepEqual(await api.call('get-merge-queue', ['other']), { result: { error: 'There is no such project.' } });
  });

  await t.test('each action of the phone reaches the queue', async () => {
    for (const action of [{ op: 'pause' }, { op: 'resume' }, { op: 'approve' }, { op: 'retry', entryId: 'a' }, { op: 'cancel', entryId: 'b' }, { op: 'start-fixer', entryId: 'c' }]) {
      assert.deepEqual(await api.call('merge-queue-action', ['p', action]), { result: { ok: true } });
    }
    assert.deepEqual(asked, [['pause', 'p'], ['resume', 'p'], ['approve', 'p'], ['retry', 'p', 'a'], ['cancel', 'p', 'b'], ['start-fixer', 'p', 'c']]);
  });

  await t.test('the automatic fixer, another action and a field that is not one are refused before the queue', async () => {
    const count = asked.length;
    for (const action of [{ op: 'auto-fixer', on: true }, { op: 'deactivate' }, { op: 'retry', entryId: 1 }, { op: 'pause', more: true }, {}]) {
      assert.deepEqual(await api.call('merge-queue-action', ['p', action]), { error: 'Wrong parameter 2 for merge-queue-action' });
    }
    assert.equal(asked.length, count);
  });

  await t.test('the log is read as the tab reads it', async () => {
    assert.deepEqual(await api.call('read-merge-queue-log', ['p', 'a']), { result: { error: 'The merge queue of this project is not on.' } });
  });

  await t.test('a refused approval says why', async () => {
    approving = async () => { throw new Error('The queue is being verified.'); };
    assert.deepEqual(await api.call('merge-queue-action', ['p', { op: 'approve' }]), { result: { error: 'The queue is being verified.' } });
  });

  await t.test('an approval is answered while its check and push still run', async (sub) => {
    sub.mock.timers.enable({ apis: ['setTimeout'] });
    let finish;
    approving = () => new Promise((resolve) => { finish = resolve; });
    let answer = null;
    const call = api.call('merge-queue-action', ['p', { op: 'approve' }]).then((value) => { answer = value; });
    await new Promise(setImmediate);
    sub.mock.timers.tick(1_999);
    await new Promise(setImmediate);
    assert.equal(answer, null);
    sub.mock.timers.tick(1);
    await call;
    assert.deepEqual(answer, { result: { ok: true } });
    finish();
    approving = async () => {};
  });

  await t.test('turning the queue on or off and the dashboard are not offered', () => {
    const methods = api.capabilities().filter((method) => method.includes('merge-queue'));
    assert.deepEqual(methods, ['get-merge-queue', 'merge-queue-action', 'read-merge-queue-log']);
    assert.equal(api.forwardsEvent('merge-queue-changed'), true);
  });
});
