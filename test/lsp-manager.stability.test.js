// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The language server manager (lsp/manager.ts) when things go wrong around a
// start: a server that dies under a write, windows that open the same server
// together, a start that fails, and a start that is still going when a window
// closes or another server needs room.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tick, makeManager, states, rpc } = require('../testing/lsp-manager-rig');

const { MAX_SERVERS } = require(srcPaths.file('lsp/manager'));

const GOPLS = { bin: 'gopls', path: '/bin/gopls', args: [] };

/** A promise the test settles when it wants what waits on it to go on. */
function gate() {
  let open;
  const opened = new Promise((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

test('a server that dies under a write: the broken pipe it reports later is logged, not thrown', async () => {
  const { manager, children, logs } = makeManager();
  const info = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  manager.fromClient(1, info.sessionId, rpc({ id: 1, method: 'initialize', params: {} }));
  assert.doesNotThrow(() => children[0].stdin.emit('error', new Error('write EPIPE')));
  assert.equal(logs.at(-1), '[lsp go] write failed: write EPIPE');
  // Stopping writes shutdown and exit to the same pipe, which can be broken just as well.
  void manager.close(1, info.sessionId);
  assert.doesNotThrow(() => children[0].stdin.emit('error', new Error('write EPIPE')));
});

test('windows that open the same server together share one start, each described with the language of its file', async () => {
  const wait = gate();
  const { manager, children, spawned } = makeManager({
    locate: async () => {
      await wait.opened;
      return { bin: 'ts', path: '/bin/ts', args: [] };
    },
  });
  const first = manager.open({ ownerId: 1, filePath: '/code/a.ts' });
  const second = manager.open({ ownerId: 1, filePath: '/code/b.tsx' });
  const third = manager.open({ ownerId: 1, filePath: '/code/c.ts' });
  await tick();
  wait.open();
  const [a, b, c] = await Promise.all([first, second, third]);
  assert.equal(children.length, 1);
  assert.equal(spawned.length, 1);
  assert.equal(a.sessionId, b.sessionId);
  assert.equal(a.sessionId, c.sessionId);
  assert.equal(a.languageId, 'typescript');
  assert.equal(b.languageId, 'typescriptreact');
  assert.equal(manager.list().length, 1);
});

test('windows that ask for a server that is not installed are all told so, and a later ask looks again', async () => {
  const wait = gate();
  let located = null;
  const { manager, children } = makeManager({
    locate: async () => {
      await wait.opened;
      return located;
    },
  });
  const asks = [manager.open({ ownerId: 1, filePath: '/code/a.go' }), manager.open({ ownerId: 1, filePath: '/code/b.go' })];
  await tick();
  wait.open();
  const answers = await Promise.all(asks);
  assert.deepEqual(
    answers.map((answer) => answer.unavailable),
    ['not-installed', 'not-installed'],
  );
  located = GOPLS;
  const later = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  assert.equal(later.state, 'starting');
  assert.equal(children.length, 1);
});

test('a start that fails for every window that waited on it leaves nothing behind, and the next ask starts again', async () => {
  let fail = true;
  const locate = async () => {
    await tick();
    if (fail) throw new Error('the search broke');
    return GOPLS;
  };
  const { manager, children } = makeManager({ locate });
  const asks = [manager.open({ ownerId: 1, filePath: '/code/a.go' }), manager.open({ ownerId: 1, filePath: '/code/b.go' })];
  const settled = await Promise.allSettled(asks);
  assert.deepEqual(
    settled.map(({ status }) => status),
    ['rejected', 'rejected'],
  );
  assert.equal(manager.list().length, 0);
  fail = false;
  const again = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  assert.equal(again.state, 'starting');
  assert.equal(children.length, 1);
});

test('an environment that cannot be made leaves the session in error, where Restart can start it, and nothing is thrown', async () => {
  let broken = true;
  const env = async () => {
    if (broken) throw new Error('no environment');
    return { PATH: '/bin' };
  };
  const { manager, sent, children } = makeManager({ env });
  const info = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  assert.equal(info.state, 'error');
  assert.equal(info.message, 'Could not start gopls: no environment');
  assert.deepEqual(states(sent), [{ state: 'error', message: 'Could not start gopls: no environment' }]);
  broken = false;
  assert.deepEqual(await manager.restart(1, info.sessionId), { ok: true });
  assert.equal(children.length, 1);
});

/** MAX_SERVERS windows with a server each whose start waits for `wait`, then one more window asking. */
async function crowd(wait) {
  const rig = makeManager({
    env: async () => {
      await wait.opened;
      return { PATH: '/bin' };
    },
  });
  const opens = [];
  for (let owner = 1; owner <= MAX_SERVERS; owner++) opens.push(rig.manager.open({ ownerId: owner, filePath: '/code/a.go' }));
  await tick();
  assert.equal(rig.manager.list().length, MAX_SERVERS);
  const extra = await rig.manager.open({ ownerId: 99, filePath: '/code/a.go' });
  return { ...rig, opens, extra };
}

test('a server that is still starting is not stopped to make room for another', async () => {
  const wait = gate();
  const { manager, children, opens, extra } = await crowd(wait);
  assert.equal(extra.unavailable, 'too-many');
  assert.deepEqual(
    manager.list().map((session) => session.state),
    Array(MAX_SERVERS).fill('starting'),
  );
  wait.open();
  const infos = await Promise.all(opens);
  assert.deepEqual(
    infos.map((info) => info.state),
    Array(MAX_SERVERS).fill('starting'),
  );
  assert.equal(children.length, MAX_SERVERS);
  assert.equal(
    children.every((child) => child.killed.length === 0),
    true,
  );
});

test('a window that closes while its server is starting leaves no process behind', async () => {
  const wait = gate();
  const { manager, children } = makeManager({
    env: async () => {
      await wait.opened;
      return { PATH: '/bin' };
    },
  });
  const pending = manager.open({ ownerId: 1, filePath: '/code/a.go' });
  await tick();
  await manager.closeOwner(1);
  wait.open();
  const info = await pending;
  assert.equal(info.state, 'stopped');
  assert.equal(children.length, 0);
  assert.deepEqual(manager.list(), []);
});
