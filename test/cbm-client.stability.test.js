// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// cbm-client.ts when codebase-memory-mcp stops answering: a request that times
// out on a session that says nothing and does not answer a ping ends that
// session, so the next call starts a new one; a session that is only slow,
// because its index is large, is left alone. Against a fake, never the real
// program.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('stream');
const { EventEmitter } = require('events');
const readline = require('readline');

const { createCbmClient } = require(srcPaths.file('cbm-client'));

const quiet = { warn() {}, info() {}, error() {} };
const FOUND = { path: '/opt/cbm/codebase-memory-mcp', version: '0.12.1', ok: true, source: 'installed' };
const forever = () => new Promise(() => {});
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A fake server; `handlers[method](params, { child, index })` answers, `index` counting the sessions started. */
function fakeSpawn(handlers) {
  const spawned = [];
  const spawnImpl = () => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.received = [];
    child.killed = false;
    child.kill = () => {
      if (child.killed) return;
      child.killed = true;
      setImmediate(() => child.emit('exit', null, 'SIGTERM'));
    };
    const index = spawned.length;
    readline.createInterface({ input: child.stdin }).on('line', async (line) => {
      const msg = JSON.parse(line);
      child.received.push(msg);
      if (msg.id == null || !msg.method) return;
      const handler = handlers[msg.method];
      const say = (body) => child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...body }) + '\n');
      if (!handler) return say({ error: { code: -32601, message: 'Method not found' } });
      try { say({ result: await handler(msg.params, { child, index }) }); } catch (err) { say({ error: { code: -32000, message: err.message } }); }
    });
    spawned.push(child);
    return child;
  };
  return { spawnImpl, spawned };
}

const INIT = { initialize: () => ({ serverInfo: { name: 'codebase-memory-mcp', version: '0.12.1' } }) };
const pings = (child) => child.received.filter((msg) => msg.method === 'ping').length;

function makeClient(handlers, options = {}) {
  const { spawnImpl, spawned } = fakeSpawn({ ...INIT, ...handlers });
  const client = createCbmClient({ locate: () => FOUND, spawnImpl, log: quiet, callTimeoutMs: 30, probeTimeoutMs: 30, ...options });
  return { client, spawned };
}

test('a session that answers nothing and no ping is ended after a time-out, and the next call starts a new one', async () => {
  const { client, spawned } = makeClient({
    'tools/call': (_params, { index }) => (index === 0 ? forever() : { structuredContent: { ok: true } }),
    ping: (_params, { index }) => (index === 0 ? forever() : {}),
  });
  const changes = [];
  client.on('change', () => changes.push(client.status().running));
  await assert.rejects(client.call('search_graph'), (err) => err.code === 'cbm-timeout');
  assert.equal(client.status().running, true, 'it is asked before it is ended');
  await wait(80);
  assert.equal(spawned[0].killed, true);
  assert.deepEqual(client.status().running, false);
  assert.match(client.status().error, /stopped answering/);
  assert.equal(changes.at(-1), false);
  assert.deepEqual(await client.call('search_graph'), { ok: true });
  assert.equal(spawned.length, 2);
  assert.equal(client.status().error, null);
  client.stop();
});

test('the calls that wait on a session that is ended are told at once, not after their own time-out', async () => {
  const { client } = makeClient({ 'tools/call': forever, ping: forever });
  const first = client.call('search_graph', {}, { timeoutMs: 30 });
  const second = client.call('trace_path', {}, { timeoutMs: 60_000 });
  const settled = await Promise.allSettled([first, second]);
  assert.equal(settled[0].reason.code, 'cbm-timeout');
  assert.equal(settled[1].reason.code, 'cbm-exited');
  assert.match(settled[1].reason.message, /stopped answering/);
});

test('a session that answers a ping stays, whatever the call is doing: an index can take long', async () => {
  const { client, spawned } = makeClient({ 'tools/call': forever, ping: () => ({}) });
  await assert.rejects(client.call('index_repository'), (err) => err.code === 'cbm-timeout');
  await wait(60);
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].killed, false);
  assert.equal(client.status().running, true);
  assert.equal(pings(spawned[0]), 1);
  client.stop();
});

test('a session that says it does not know ping is alive as well', async () => {
  const { client, spawned } = makeClient({ 'tools/call': forever });
  await assert.rejects(client.call('index_repository'), (err) => err.code === 'cbm-timeout');
  await wait(60);
  assert.equal(spawned[0].killed, false);
  client.stop();
});

test('a session that answered another request meanwhile is not asked, its slow call is only slow', async () => {
  const { client, spawned } = makeClient({
    'tools/call': (params) => (params.name === 'slow' ? forever() : { structuredContent: { fast: true } }),
    ping: forever,
  });
  const slow = client.call('slow');
  await wait(5);
  assert.deepEqual(await client.call('fast'), { fast: true });
  await assert.rejects(slow, (err) => err.code === 'cbm-timeout');
  await wait(60);
  assert.equal(pings(spawned[0]), 0);
  assert.equal(spawned[0].killed, false);
  client.stop();
});

test('calls that time out together ask one ping', async () => {
  const { client, spawned } = makeClient({ 'tools/call': forever, ping: forever });
  await Promise.allSettled([client.call('a'), client.call('b'), client.call('c')]);
  await wait(60);
  assert.equal(pings(spawned[0]), 1);
});

test('a session that hangs three times in a minute waits for Restart, which starts it again', async () => {
  const clock = 1000;
  const { client, spawned } = makeClient({
    'tools/call': (_params, { index }) => (index < 3 ? forever() : { structuredContent: { ok: true } }),
    ping: (_params, { index }) => (index < 3 ? forever() : {}),
  }, { now: () => clock });
  for (let i = 0; i < 3; i++) {
    await assert.rejects(client.call('search_graph'), (err) => err.code === 'cbm-timeout');
    await wait(60);
  }
  await assert.rejects(client.call('search_graph'), (err) => err.code === 'cbm-halted');
  assert.equal(client.status().halted, true);
  assert.equal(spawned.length, 3);
  client.reset();
  assert.deepEqual(await client.call('search_graph'), { ok: true });
  assert.equal(spawned.length, 4);
  client.stop();
});

test('a session that was stopped while it was asked is not counted as hung', async () => {
  const { client } = makeClient({ 'tools/call': forever, ping: forever });
  await assert.rejects(client.call('search_graph'), (err) => err.code === 'cbm-timeout');
  client.stop();
  await wait(60);
  assert.equal(client.status().error, null);
  assert.equal(client.status().halted, false);
});
