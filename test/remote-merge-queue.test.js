// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's merge queue for a paired phone (src/main/remote-merge-queue.ts): the Queue tab's own handlers behind it,
// the repository by its name, and the queue turned on only for a repository of the project.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');

const { createRemoteApi } = require(paths.file('remote-api'));
const ipcRegistry = require(paths.file('ipc-registry'));
const { registerMergeQueue } = require('../src/main/merge-queue/ipc');
const switching = require('../src/main/merge-queue/switching');
require(paths.file('remote-merge-queue'));

const api = createRemoteApi({ getHandler: ipcRegistry.getHandler });
const asked = [];
const noGit = async () => ({ code: 1, stdout: '', stderr: '' });
/** How the queue answers an approval: a yes, unless a test says otherwise. */
let approving = async () => {};
/** How the queue answers being turned on. */
let activating = async (_projectId, { repository }) => ({ ok: true, repository, warnings: ['It has hooks of its own.'] });
let view = { enabled: true, repository: '/home/someone/work/shop', landing: 'approve', strategy: 'merge', unsupported: null };

/** The Queue tab's handlers over a queue that only records what it is asked, registered where the phone's methods look. */
function register() {
  const ipc = fakeIpc();
  ipcRegistry.install(ipc.ipcMain);
  const act =
    (name) =>
    async (...args) => {
      asked.push([name, ...args]);
    };
  registerMergeQueue(ipc.ipcMain, {
    projectIds: () => ['p'],
    service: {
      view: () => view,
      repositories: async () => [],
      sharing: () => [],
      pause: act('pause'),
      resume: act('resume'),
      approve: (...args) => {
        asked.push(['approve', ...args]);
        return approving();
      },
      retry: act('retry'),
      cancel: act('cancel'),
      deactivate: act('deactivate'),
      activate: (...args) => {
        asked.push(['activate', ...args]);
        return activating(...args);
      },
    },
    fixers: { fixOf: () => null, auto: () => true, setAuto: act('auto'), start: act('start-fixer'), forget: () => {} },
    engine: { failures: async () => [] },
    host: { squadMembers: () => [] },
    git: noGit,
    program: () => '/bin/git-mq',
    checkCommand: () => '',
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

  await t.test("the state is the tab's, with the repository by the name of its folder", async () => {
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
    for (const action of [{ op: 'pause' }, { op: 'resume' }, { op: 'approve', entryIds: ['a'] }, { op: 'retry', entryId: 'a' }, { op: 'cancel', entryId: 'b' }, { op: 'start-fixer', entryId: 'c' }, { op: 'auto-fixer', on: false }]) {
      assert.deepEqual(await api.call('merge-queue-action', ['p', action]), { result: { ok: true } });
    }
    assert.deepEqual(asked, [
      ['pause', 'p'],
      ['resume', 'p'],
      ['approve', 'p', ['a']],
      ['retry', 'p', 'a'],
      ['cancel', 'p', 'b'],
      ['start-fixer', 'p', 'c'],
      ['auto', 'p', false],
    ]);
  });

  await t.test('another action and a field that is not one are refused before the queue', async () => {
    const count = asked.length;
    for (const action of [{ op: 'auto-fixer' }, { op: 'auto-fixer', on: 'yes' }, { op: 'auto-fixer', on: true, entryId: 'a' }, { op: 'pause', on: true }, { op: 'deactivate' }, { op: 'retry', entryId: 1 }, { op: 'approve', entryIds: [1] }, { op: 'pause', more: true }, {}]) {
      assert.deepEqual(await api.call('merge-queue-action', ['p', action]), { error: 'Wrong parameter 2 for merge-queue-action' });
    }
    assert.equal(asked.length, count);
  });

  await t.test('the log is read as the tab reads it', async () => {
    assert.deepEqual(await api.call('read-merge-queue-log', ['p', 'a']), { result: { error: 'The merge queue of this project is not on.' } });
  });

  await t.test('a refused approval says why', async () => {
    approving = async () => {
      throw new Error('The queue is being verified.');
    };
    assert.deepEqual(await api.call('merge-queue-action', ['p', { op: 'approve', entryIds: [] }]), { result: { error: 'The queue is being verified.' } });
  });

  await t.test("the set-up is the tab's, and the queue is turned on and off", async () => {
    const { result } = await api.call('get-merge-queue-setup', ['p']);
    assert.deepEqual([result.integrationBranch, result.repositories], ['merge-queue', []]);
    asked.length = 0;
    const request = { repository: '/home/someone/work/shop', landing: 'approve' };
    assert.deepEqual(await api.call('activate-merge-queue', ['p', request]), { result: { ok: true, repository: request.repository, warnings: ['It has hooks of its own.'] } });
    assert.deepEqual(await api.call('deactivate-merge-queue', ['p']), { result: { ok: true } });
    assert.deepEqual(asked, [
      ['activate', 'p', request],
      ['deactivate', 'p'],
    ]);
    for (const [method, ...more] of [['get-merge-queue-setup'], ['activate-merge-queue', request], ['deactivate-merge-queue']]) {
      assert.deepEqual(await api.call(method, ['other', ...more]), { result: { error: 'There is no such project.' } }, method);
    }
  });

  await t.test('a request that is not whole, or has more, is refused before the queue', async () => {
    const count = asked.length;
    const repository = '/home/someone/work/shop';
    for (const request of [null, {}, { repository }, { landing: 'direct' }, { repository: 'shop', landing: 'direct' }, { repository, landing: 'force' }, { repository, landing: 'direct', strategy: 'merge' }]) {
      assert.deepEqual(await api.call('activate-merge-queue', ['p', request]), { error: 'Wrong parameter 2 for activate-merge-queue' });
    }
    assert.equal(asked.length, count);
  });

  await t.test("a repository that is not one of the project's is refused by the queue itself", async () => {
    const deps = { git: noGit, projects: () => [{ id: 'p', folders: [] }], platform: 'linux' };
    activating = (projectId, request) => switching.activate(deps, projectId, request);
    const { result } = await api.call('activate-merge-queue', ['p', { repository: '/home/someone/elsewhere', landing: 'direct' }]);
    assert.equal(result.ok, false);
    assert.equal(result.error, "This repository is not one of the project's.");
  });

  await t.test('the dashboard is not offered', () => {
    const methods = api.capabilities().filter((method) => method.includes('merge-queue'));
    assert.deepEqual(methods.sort(), ['activate-merge-queue', 'deactivate-merge-queue', 'get-merge-queue', 'get-merge-queue-setup', 'merge-queue-action', 'read-merge-queue-log']);
    assert.equal(api.forwardsEvent('merge-queue-changed'), true);
  });
});
